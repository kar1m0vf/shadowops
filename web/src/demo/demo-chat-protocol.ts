import { z } from "zod";

export const demoChatMessageLimit = 600;

const fieldSchema = z.enum([
  "transaction",
  "customer",
  "merchant",
  "amount",
  "currency",
  "date",
  "status",
]);

const contextSchema = z.strictObject({
  requestIds: z.array(z.string().regex(/^REQ-[0-9]{4}$/)).max(3),
  fields: z.array(fieldSchema).max(7),
});

// The client can hint at a screen and an intent, never supply register facts.
const viewSchema = z.strictObject({
  requestId: z.enum(["REQ-1001", "REQ-1002", "REQ-1003"]),
  phase: z.enum(["review", "running", "matched", "pending", "created", "blocked"]),
}).refine(({ requestId, phase }) =>
  requestId !== "REQ-1003" || !["matched", "pending", "created"].includes(phase),
);

const focusSchema = z.enum([
  "reason", "paymentStatus", "disputeStatus", "next", "verify", "amount",
  "merchant", "payment", "request", "count", "block",
]);

export const demoChatRequestSchema = z.strictObject({
  message: z.string().trim().min(1).max(demoChatMessageLimit),
  locale: z.enum(["en", "ru"]).optional(),
  view: viewSchema.optional(),
  context: contextSchema.optional(),
  focus: focusSchema.optional(),
});

export const demoChatAnswerSchema = z.object({
  reply: z.string().trim().min(1).max(4000),
  context: contextSchema.optional(),
  focus: focusSchema.optional(),
});

export type DemoChatField = z.infer<typeof fieldSchema>;
export type DemoChatContext = z.infer<typeof contextSchema>;
export type DemoChatFocus = z.infer<typeof focusSchema>;
export type DemoChatView = z.infer<typeof viewSchema>;
export type DemoChatHints = Omit<z.infer<typeof demoChatRequestSchema>, "message" | "context">;
export type DemoChatAnswer = { reply: string; context: DemoChatContext; focus?: DemoChatFocus };
