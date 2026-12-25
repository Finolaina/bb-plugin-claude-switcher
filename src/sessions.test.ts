import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { nodeSessionsIo } from "./node-io.js";
import { oneProjectsFolder, projectKey, shareSessions, type SessionsIo } from "./sessions.js";

/**
 * An in-memory filesystem: files, directories and symlinks by absolute
 * path, plus the resolved path of any path that is a link (or sits under
 * one). Records every link and symlink made. A file's content is an
 * object a hard link shares, and a symlink reads through to its target.
 */
function memoryFs() {
  const files = new Set<string>();
  const dirs = new Set<string>(["/"]);
  const symlinks = new Map<string, string>();
  /** realpath overrides: a path that resolves elsewhere (a symlinked dir). */
  const real = new Map<string, string>();
  const made: string[] = [];
  const contents = new Map<string, { text: string }>();
  /** Where a path's content lives: through every symlink. */
  const resolve = (p: string): string =>
    symlinks.has(p) ? resolve(symlinks.get(p)!) : p;
  const append = (p: string, text: string) => {
    contents.get(resolve(p))!.text += text;
  };
  const read = (p: string) => contents.get(resolve(p))?.text;
  const failures = new Map<string, NodeJS.ErrnoException>();
  const parent = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";
  const exists = (p: string) => files.has(p) || dirs.has(p) || symlinks.has(p);
  function addDir(p: string) {
    for (let d = p; d !== "/" && !dirs.has(d); d = parent(d)) dirs.add(d);
  }
  function addFile(p: string, text = "") {
    addDir(parent(p));
    files.add(p);
    contents.set(p, { text });
  }
  function fail(op: string, path: string, code: string) {
    failures.set(
      `${op} ${path}`,
      Object.assign(new Error(`${code}: ${op} ${path}`), { code }),
    );
  }
  function check(op: string, path: string) {
    const error = failures.get(`${op} ${path}`);
    if (error !== undefined) throw error;
  }
  const io: SessionsIo = {
    exists: async (p) => exists(p),
    async realpath(p) {
      check("realpath", p);
      for (const [from, to] of real)
        if (p === from || p.startsWith(`${from}/`))
          return to + p.slice(from.length);
      if (!exists(p))
        throw Object.assign(new Error(`ENOENT: ${p}`), { code: "ENOENT" });
      return p;
    },
    async entries(dir) {
      check("entries", dir);
      const out: { name: string; directory: boolean }[] = [];
      for (const p of [...files, ...dirs, ...symlinks.keys()]) {
        if (p !== "/" && parent(p) === dir)
          out.push({
            name: p.slice(dir.length + 1),
            directory: dirs.has(p) || dirs.has(symlinks.get(p) ?? ""),
          });
      }
      return out.sort((a, b) => a.name.localeCompare(b.name));
    },
    async mkdir(dir) {
      check("mkdir", dir);
      if (!dirs.has(dir)) made.push(`mkdir ${dir}`);
      addDir(dir);
    },
    async link(existing, path) {
      check("link", path);
      if (exists(path))
        throw Object.assign(new Error(`EEXIST: ${path}`), { code: "EEXIST" });
      files.add(path);
      contents.set(path, contents.get(resolve(existing))!);
      made.push(`link ${existing} -> ${path}`);
    },
    async symlink(target, path) {
      check("symlink", path);
      if (exists(path))
        throw Object.assign(new Error(`EEXIST: ${path}`), { code: "EEXIST" });
      symlinks.set(path, target);
      made.push(`symlink ${target} -> ${path}`);
    },
  };
  return {
    io,
    files,
    dirs,
    symlinks,
    real,
    made,
    addDir,
    addFile,
    fail,
    append,
    read,
  };
}

const PROJECT = "/home/aitor/Desarrollo/Maquinas";
const KEY = "-home-aitor-Desarrollo-Maquinas";
const TEAM1 = "/home/aitor/.claude-cuentas/team1";
const TEAM2 = "/home/aitor/.claude-cuentas/team2";
const DEFAULT = "/home/aitor/.claude";

describe("projectKey", () => {
  it("is the path with every character but letters and digits turned into a dash, as Claude Code names it", () => {
    expect(projectKey("/home/aitor/Desarrollo/Maquinas")).toBe(
      "-home-aitor-Desarrollo-Maquinas",
    );
    // Measured on the Mac (ls ~/.claude/projects, 2026-10-29).
    expect(
      projectKey("/Users/aitor/Desarrollo/bb-plugin-claude-accounts"),
    ).toBe("-Users-aitor-Desarrollo-bb-plugin-claude-accounts");
    expect(projectKey("/Users/aitor/.bb/plugins/x_y")).toBe(
      "-Users-aitor--bb-plugins-x-y",
    );
  });
});

describe("shareSessions", () => {
  it("links into the target every session it lacks, with its folder, and touches none it has", async () => {
    const fs = memoryFs();
    fs.addDir(PROJECT);
    fs.addFile(`${TEAM1}/projects/${KEY}/aaa.jsonl`);
    fs.addDir(`${TEAM1}/projects/${KEY}/aaa/subagents`);
    fs.addFile(`${TEAM1}/projects/${KEY}/bbb.jsonl`);
    // Already in the target: left alone, though team1 has it too.
    fs.addFile(`${TEAM2}/projects/${KEY}/bbb.jsonl`);
    // Not a session's folder (no jsonl of that name): not linked.
    fs.addDir(`${TEAM1}/projects/${KEY}/memory`);
    const result = await shareSessions({
      projectPath: PROJECT,
      target: TEAM2,
      sources: [TEAM1, DEFAULT],
      io: fs.io,
    });
    expect(result).toEqual({ linked: 1, skipped: null, errors: [] });
    expect(fs.made).toEqual([
      `link ${TEAM1}/projects/${KEY}/aaa.jsonl -> ${TEAM2}/projects/${KEY}/aaa.jsonl`,
      `symlink ${TEAM1}/projects/${KEY}/aaa -> ${TEAM2}/projects/${KEY}/aaa`,
    ]);
  });

  it("does nothing where the target's projects directory is the source's (the Mac, or Linux once linked)", async () => {
    const fs = memoryFs();
    fs.addDir(PROJECT);
    fs.addDir("/home/aitor/.claude/projects");
    fs.addFile(`${TEAM1}/projects/${KEY}/aaa.jsonl`);
    fs.addDir(`${TEAM2}/projects`);
    fs.real.set(`${TEAM1}/projects`, "/home/aitor/.claude/projects");
    fs.real.set(`${TEAM2}/projects`, "/home/aitor/.claude/projects");
    const result = await shareSessions({
      projectPath: PROJECT,
      target: TEAM2,
      sources: [TEAM1, DEFAULT],
      io: fs.io,
    });
    expect(result).toEqual({ linked: 0, skipped: "shared", errors: [] });
    expect(fs.made).toEqual([]);
  });

  it("tells when every account's projects directory is the target's, and only then", async () => {
    const fs = memoryFs();
    fs.addDir("/home/aitor/.claude/projects");
    fs.addDir(`${TEAM1}/projects`);
    fs.addDir(`${TEAM2}/projects`);
    fs.real.set(`${TEAM1}/projects`, "/home/aitor/.claude/projects");
    fs.real.set(`${TEAM2}/projects`, "/home/aitor/.claude/projects");
    const told = (sources: string[], target = TEAM2) => oneProjectsFolder({ target, sources, io: fs.io });
    // An account with no conversation at all has none to bring.
    expect(await told([TEAM1, DEFAULT, TEAM2, "/nowhere"])).toBe(true);
    expect(await told([TEAM1], "/nowhere")).toBe(false);
    fs.addDir("/other/projects");
    expect(await told([TEAM1, "/other"])).toBe(false);
    // One that never answers keeps no other folder waiting (Codex CS032-002).
    const stuck: SessionsIo = {
      ...fs.io,
      realpath: (p) => (p.startsWith("/stuck") ? new Promise<string>(() => {}) : fs.io.realpath(p)),
    };
    expect(await oneProjectsFolder({ target: TEAM2, sources: ["/stuck", TEAM1, "/other"], io: stuck })).toBe(false);
    // A link to nowhere, and one not read: not known (Codex CS032-001).
    fs.symlinks.set("/broken/projects", "/unmounted/projects");
    fs.fail("realpath", "/broken/projects", "ENOENT");
    expect(await told([TEAM1, "/broken"])).toBe(false);
    fs.fail("realpath", `${TEAM1}/projects`, "EACCES");
    expect(await told([TEAM1, DEFAULT])).toBe(false);
  });

  it("skips a project whose path is not on this machine", async () => {
    const fs = memoryFs();
    fs.addFile(`${TEAM1}/projects/${KEY}/aaa.jsonl`);
    const result = await shareSessions({
      projectPath: PROJECT,
      target: TEAM2,
      sources: [TEAM1],
      io: fs.io,
    });
    expect(result).toEqual({ linked: 0, skipped: "no-project-dir", errors: [] });
    expect(fs.made).toEqual([]);
  });

  it("creates the target's project directory, and links a session across filesystems with a symlink", async () => {
    const fs = memoryFs();
    fs.addDir(PROJECT);
    fs.addFile(`${TEAM1}/projects/${KEY}/aaa.jsonl`);
    fs.fail("link", `${TEAM2}/projects/${KEY}/aaa.jsonl`, "EXDEV");
    const result = await shareSessions({
      projectPath: PROJECT,
      target: TEAM2,
      sources: [TEAM1],
      io: fs.io,
    });
    expect(result).toEqual({ linked: 1, skipped: null, errors: [] });
    expect(fs.made).toEqual([
      `mkdir ${TEAM2}/projects/${KEY}`,
      `symlink ${TEAM1}/projects/${KEY}/aaa.jsonl -> ${TEAM2}/projects/${KEY}/aaa.jsonl`,
    ]);
  });

  it("collects what failed and goes on with the rest, never throwing", async () => {
    const fs = memoryFs();
    fs.addDir(PROJECT);
    fs.addFile(`${TEAM1}/projects/${KEY}/aaa.jsonl`);
    fs.addFile(`${TEAM1}/projects/${KEY}/bbb.jsonl`);
    fs.addFile(`${DEFAULT}/projects/${KEY}/ccc.jsonl`);
    fs.addDir(`${TEAM2}/projects/${KEY}`);
    fs.fail("link", `${TEAM2}/projects/${KEY}/aaa.jsonl`, "EACCES");
    // A source that cannot be listed does not stop the next one.
    fs.fail("entries", `${DEFAULT}/projects/${KEY}`, "EIO");
    fs.addFile(`${TEAM1}/projects/${KEY}/bbb.jsonl`);
    const result = await shareSessions({
      projectPath: PROJECT,
      target: TEAM2,
      sources: [TEAM1, DEFAULT],
      io: fs.io,
    });
    expect(result.linked).toBe(1);
    expect(result.skipped).toBeNull();
    expect(result.errors).toEqual([
      `${TEAM2}/projects/${KEY}/aaa.jsonl: EACCES: link ${TEAM2}/projects/${KEY}/aaa.jsonl`,
      `${DEFAULT}/projects/${KEY}: EIO: entries ${DEFAULT}/projects/${KEY}`,
    ]);
    // Even a filesystem that throws on its first look is an error, not a throw.
    const broken = memoryFs();
    broken.io.exists = async () => {
      throw new Error("EIO: exists");
    };
    await expect(
      shareSessions({ projectPath: PROJECT, target: TEAM2, sources: [TEAM1], io: broken.io }),
    ).resolves.toEqual({ linked: 0, skipped: null, errors: ["EIO: exists"] });
  });

  it("also shares the sessions kept under the project's resolved path", async () => {
    const fs = memoryFs();
    // On the NUC /Users/aitor is a link to /home/aitor: bb may name the
    // project by one and Claude Code by the other.
    fs.addDir(PROJECT);
    fs.real.set("/Users/aitor", "/home/aitor");
    fs.addFile(`${TEAM1}/projects/${KEY}/aaa.jsonl`);
    fs.addFile(`${TEAM1}/projects/-Users-aitor-Desarrollo-Maquinas/old.jsonl`);
    fs.addDir("/Users/aitor/Desarrollo/Maquinas");
    const result = await shareSessions({
      projectPath: "/Users/aitor/Desarrollo/Maquinas",
      target: TEAM2,
      sources: [TEAM1],
      io: fs.io,
    });
    expect(result).toEqual({ linked: 2, skipped: null, errors: [] });
    expect(fs.files.has(`${TEAM2}/projects/${KEY}/aaa.jsonl`)).toBe(true);
    expect(
      fs.files.has(`${TEAM2}/projects/-Users-aitor-Desarrollo-Maquinas/old.jsonl`),
    ).toBe(true);
  });

  it("links the file a session's symlink resolves to, also across filesystems", async () => {
    const fs = memoryFs();
    fs.addDir(PROJECT);
    fs.addFile(`${TEAM1}/archive/aaa.jsonl`);
    fs.addFile(`${TEAM1}/projects/${KEY}/aaa.jsonl`);
    fs.addFile(`${TEAM1}/archive/bbb.jsonl`);
    fs.addFile(`${TEAM1}/projects/${KEY}/bbb.jsonl`);
    fs.real.set(`${TEAM1}/projects/${KEY}/aaa.jsonl`, `${TEAM1}/archive/aaa.jsonl`);
    fs.real.set(`${TEAM1}/projects/${KEY}/bbb.jsonl`, `${TEAM1}/archive/bbb.jsonl`);
    fs.fail("link", `${TEAM2}/projects/${KEY}/bbb.jsonl`, "EXDEV");
    await shareSessions({
      projectPath: PROJECT,
      target: TEAM2,
      sources: [TEAM1],
      io: fs.io,
    });
    expect(fs.made.filter((m) => !m.startsWith("mkdir"))).toEqual([
      `link ${TEAM1}/archive/aaa.jsonl -> ${TEAM2}/projects/${KEY}/aaa.jsonl`,
      `symlink ${TEAM1}/archive/bbb.jsonl -> ${TEAM2}/projects/${KEY}/bbb.jsonl`,
    ]);
  });

  it.each([
    ["the same filesystem (a hard link)", null],
    ["two filesystems (a symlink)", "EXDEV"],
  ])(
    "keeps one transcript across a move there and back, on %s",
    async (_, linkError) => {
      const fs = memoryFs();
      fs.addDir(PROJECT);
      const a = `${TEAM1}/projects/${KEY}/aaa.jsonl`;
      const b = `${TEAM2}/projects/${KEY}/aaa.jsonl`;
      fs.addFile(a, "turn 1\n");
      if (linkError !== null) fs.fail("link", b, linkError);
      // team1 -> team2: the thread goes on there.
      await shareSessions({
        projectPath: PROJECT,
        target: TEAM2,
        sources: [TEAM1],
        io: fs.io,
      });
      fs.append(b, "turn 2\n");
      // team2 -> team1: team1 already has the session, and it is the same.
      const back = await shareSessions({
        projectPath: PROJECT,
        target: TEAM1,
        sources: [TEAM2],
        io: fs.io,
      });
      expect(back).toEqual({ linked: 0, skipped: null, errors: [] });
      expect(fs.read(a)).toBe("turn 1\nturn 2\n");
      expect(fs.read(b)).toBe("turn 1\nturn 2\n");
    },
  );

  it("reports a source whose projects directory cannot be resolved, and goes on with the others", async () => {
    const fs = memoryFs();
    fs.addDir(PROJECT);
    fs.addFile(`${TEAM1}/projects/${KEY}/aaa.jsonl`);
    fs.addFile(`${DEFAULT}/projects/${KEY}/bbb.jsonl`);
    fs.fail("realpath", `${TEAM1}/projects`, "EACCES");
    const result = await shareSessions({
      projectPath: PROJECT,
      target: TEAM2,
      sources: [TEAM1, DEFAULT],
      io: fs.io,
    });
    expect(result).toEqual({
      linked: 1,
      skipped: null,
      errors: [`${TEAM1}/projects: EACCES: realpath ${TEAM1}/projects`],
    });
    // A missing one is no error: that account has no sessions.
    const none = memoryFs();
    none.addDir(PROJECT);
    expect(
      await shareSessions({
        projectPath: PROJECT,
        target: TEAM2,
        sources: [TEAM1],
        io: none.io,
      }),
    ).toEqual({ linked: 0, skipped: null, errors: [] });
  });
});

describe("shareSessions on the real filesystem", () => {
  let base = "";
  afterEach(async () => {
    if (base !== "") await rm(base, { recursive: true, force: true });
    base = "";
  });

  it("links the transcript a relative symlink points at, not the symlink", async () => {
    base = await mkdtemp(join(tmpdir(), "claude-sessions-"));
    const project = join(base, "project");
    await mkdir(project);
    const key = projectKey(project);
    const from = join(base, "a");
    const to = join(base, "b");
    await mkdir(join(from, "archive"), { recursive: true });
    await mkdir(join(from, "projects", key), { recursive: true });
    await writeFile(join(from, "archive", "s.jsonl"), "turn 1\n");
    // Relative to its own directory: copied as is elsewhere, it points at nothing.
    await symlink("../../archive/s.jsonl", join(from, "projects", key, "s.jsonl"));
    const result = await shareSessions({
      projectPath: project,
      target: to,
      sources: [from],
      io: nodeSessionsIo(),
    });
    expect(result).toEqual({ linked: 1, skipped: null, errors: [] });
    expect(await readFile(join(to, "projects", key, "s.jsonl"), "utf8")).toBe(
      "turn 1\n",
    );
  });
});
