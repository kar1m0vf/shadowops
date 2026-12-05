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

export const demoChatRequestSchema = z.strictObject({
  message: z.string().trim().min(1).max(demoChatMessageLimit),
  context: contextSchema.optional(),
});

export const demoChatAnswerSchema = z.object({
  reply: z.string().trim().min(1).max(4000),
  context: contextSchema.optional(),
});

export type DemoChatField = z.infer<typeof fieldSchema>;
export type DemoChatContext = z.infer<typeof contextSchema>;
export type DemoChatAnswer = { reply: string; context: DemoChatContext };
