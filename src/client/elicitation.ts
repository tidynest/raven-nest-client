// src/client/elicitation.ts
// Answers a server's `elicitation/create` request: the server asks the person
// at the terminal something before it goes on. raven-nest-mcp uses it to get
// a human yes before an exploit runs.
//
// Only one kind of form is answered, a single yes-or-no field. Anything else
// is declined, since a yes typed at a prompt should mean exactly one thing.

/** Asks the person a yes-or-no question. Resolves true for yes. */
export type Confirm = (message: string) => Promise<boolean>;

/** The `elicitation/create` parameters this client reads. */
export interface ElicitParams {
    /** Absent on older servers, where it means "form". */
    mode?: string;
    message?: string;
    requestedSchema?: {
        properties?: Record<string, { type?: string; description?: string }>;
    };
}

/** The reply to `elicitation/create`. `content` is only sent on accept. */
export interface ElicitResult {
    action: "accept" | "decline" | "cancel";
    content?: Record<string, unknown>;
}

const DECLINE: ElicitResult = { action: "decline" };

/** Put the request to the person and build the reply.
 *  Declines without asking when there is nobody to ask (`confirm` undefined,
 *  as when the client runs without a terminal) and when the form is anything
 *  but one boolean field. */
export async function answerElicitation(
    params: ElicitParams | undefined,
    confirm: Confirm | undefined,
): Promise<ElicitResult> {
    const fields = Object.entries(params?.requestedSchema?.properties ?? {});
    const [name, field] = fields[0] ?? [];
    const yesOrNo = fields.length === 1 && field?.type === "boolean";
    if (!confirm || !name || !yesOrNo || (params?.mode ?? "form") !== "form") return DECLINE;

    const question = [params?.message, field?.description].filter(Boolean).join("\n");
    return (await confirm(question))
        ? { action: "accept", content: { [name]: true } }
        : DECLINE;
}
