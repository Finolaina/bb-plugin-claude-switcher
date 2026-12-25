// The question bb's own provider-retry plugin asks, as a turn fails on a
// limit, to every plugin that routes turns: can another attempt run, and when?
// Its method and shapes are bb's (bb-app 0.51.0, plugins/provider-retry);
// answered, provider-retry stops judging by one account's reset.
import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const availabilityMethod = "provider-retry.v1.availability";

export const availabilitySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("not-routed") }),
  z.object({ kind: z.literal("ready") }),
  z.object({ kind: z.literal("blocked"), retryAt: z.number().int().nonnegative() }),
  z.object({
    kind: z.literal("unavailable"),
    reason: z.enum(["no-enabled-account", "authentication", "reset-unknown", "source-unavailable"]),
  }),
]);
export type Availability = z.infer<typeof availabilitySchema>;

export const availabilityContract = defineRpcContract({
  [availabilityMethod]: {
    input: z.object({ threadId: z.string().min(1), requestId: z.string().min(1) }),
    output: availabilitySchema,
  },
});
