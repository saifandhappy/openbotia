export interface AppealContext {
  readonly id: string;
  readonly banId: string;
  readonly memberId: string;
  readonly hardBan: boolean;
  readonly honeypotIncidentId: string | null;
  readonly antiraidEventId: string | null;
}

export interface AppealReviewAction {
  readonly id: string;
  readonly kind: "accept_unban" | "reject" | "erase_text";
  readonly appealId: string;
  readonly reviewerId: string;
  readonly message: string | null;
  readonly guard: Readonly<{
    confirmationRequired: true;
    reversible: true;
    confirmation: `confirm:${string}`;
    rollback: "reban_from_case" | "reopen_appeal" | "restore_text_archive";
  }>;
}

export type AppealState =
  | Readonly<{ phase: "open"; approvals: readonly string[]; ownerApproved: boolean }>
  | Readonly<{
      phase: "awaiting_user";
      approvals: readonly string[];
      ownerApproved: boolean;
      question: string;
    }>
  | Readonly<{
      phase: "decision_planned";
      approvals: readonly string[];
      ownerApproved: boolean;
      action: AppealReviewAction;
    }>
  | Readonly<{ phase: "accepted"; action: AppealReviewAction }>
  | Readonly<{ phase: "rejected"; action: AppealReviewAction }>
  | Readonly<{ phase: "withdrawn" }>
  | Readonly<{ phase: "text_erased"; action: AppealReviewAction }>;

export class AppealReviewStateMachine {
  #state: AppealState = { phase: "open", approvals: [], ownerApproved: false };
  readonly appeal: AppealContext;
  readonly #requiredApprovals: number;

  constructor(appeal: AppealContext, requiredApprovals: number) {
    if (
      !appeal.id ||
      !appeal.banId ||
      !appeal.memberId ||
      !Number.isInteger(requiredApprovals) ||
      requiredApprovals < 1 ||
      requiredApprovals > 20
    ) {
      throw new Error("Appeal review context and approval count are invalid.");
    }
    this.appeal = structuredClone(appeal);
    this.#requiredApprovals = requiredApprovals;
  }

  get state(): AppealState {
    return structuredClone(this.#state);
  }

  approve(reviewerId: string, isOwner: boolean): boolean {
    assertReviewer(reviewerId);
    if (this.#state.phase !== "open") {
      throw new Error("Approval votes require an open appeal.");
    }
    if (this.#state.approvals.includes(reviewerId)) {
      throw new Error("A reviewer cannot vote more than once.");
    }
    const approvals = [...this.#state.approvals, reviewerId];
    const ownerApproved = this.#state.ownerApproved || isOwner;
    this.#state = { phase: "open", approvals, ownerApproved };
    return approvals.length >= this.#requiredApprovals && (!this.appeal.hardBan || ownerApproved);
  }

  requestReply(reviewerId: string, question: string): void {
    assertReviewer(reviewerId);
    if (this.#state.phase !== "open") {
      throw new Error("Staff may request a reply only on an open appeal.");
    }
    if (question.trim().length === 0 || question.length > 2_000) {
      throw new Error("Staff appeal question must contain 1 to 2000 characters.");
    }
    this.#state = {
      phase: "awaiting_user",
      approvals: this.#state.approvals,
      ownerApproved: this.#state.ownerApproved,
      question,
    };
  }

  receiveReply(answer: string): void {
    if (this.#state.phase !== "awaiting_user") {
      throw new Error("No staff question is awaiting a user reply.");
    }
    if (answer.trim().length === 0 || answer.length > 8_000) {
      throw new Error("Appeal reply is missing or too long.");
    }
    this.#state = {
      phase: "open",
      approvals: this.#state.approvals,
      ownerApproved: this.#state.ownerApproved,
    };
  }

  planAccept(reviewerId: string, isOwner: boolean, message: string | null): AppealReviewAction {
    assertReviewer(reviewerId);
    if (this.#state.phase !== "open") {
      throw new Error("Acceptance requires an open appeal.");
    }
    if (
      this.#state.approvals.length < this.#requiredApprovals ||
      (this.appeal.hardBan && !this.#state.ownerApproved)
    ) {
      throw new Error("Acceptance has not reached the required independent approvals.");
    }
    void isOwner;
    return this.planDecision("accept_unban", reviewerId, message, "reban_from_case");
  }

  planReject(reviewerId: string, message: string | null): AppealReviewAction {
    assertReviewer(reviewerId);
    if (this.#state.phase !== "open") {
      throw new Error("Rejection requires an open appeal.");
    }
    return this.planDecision("reject", reviewerId, message, "reopen_appeal");
  }

  planEraseText(reviewerId: string): AppealReviewAction {
    assertReviewer(reviewerId);
    if (this.#state.phase !== "accepted" && this.#state.phase !== "rejected") {
      throw new Error("Appeal text can be erased only after a decision.");
    }
    const action = reviewAction(
      "erase_text",
      this.appeal.id,
      reviewerId,
      null,
      "restore_text_archive",
    );
    this.#state = {
      phase: "decision_planned",
      approvals: [],
      ownerApproved: false,
      action,
    };
    return structuredClone(action);
  }

  confirmDecision(actionId: string, confirmation: string): void {
    if (this.#state.phase !== "decision_planned") {
      throw new Error("No appeal decision is awaiting confirmation.");
    }
    const action = this.#state.action;
    if (action.id !== actionId || action.guard.confirmation !== confirmation) {
      throw new Error("Appeal decision requires its exact confirmation token.");
    }
    if (action.kind === "accept_unban") {
      this.#state = { phase: "accepted", action };
    } else if (action.kind === "reject") {
      this.#state = { phase: "rejected", action };
    } else {
      this.#state = { phase: "text_erased", action };
    }
  }

  withdraw(): void {
    if (this.#state.phase !== "open" && this.#state.phase !== "awaiting_user") {
      throw new Error("Only an undecided appeal can be withdrawn.");
    }
    this.#state = { phase: "withdrawn" };
  }

  private planDecision(
    kind: "accept_unban" | "reject",
    reviewerId: string,
    message: string | null,
    rollback: AppealReviewAction["guard"]["rollback"],
  ): AppealReviewAction {
    if (message !== null && (message.length === 0 || message.length > 4_000)) {
      throw new Error("Appeal decision message must contain 1 to 4000 characters.");
    }
    const action = reviewAction(kind, this.appeal.id, reviewerId, message, rollback);
    if (this.#state.phase !== "open") {
      throw new Error("The appeal is no longer open.");
    }
    this.#state = {
      phase: "decision_planned",
      approvals: this.#state.approvals,
      ownerApproved: this.#state.ownerApproved,
      action,
    };
    return structuredClone(action);
  }
}

function reviewAction(
  kind: AppealReviewAction["kind"],
  appealId: string,
  reviewerId: string,
  message: string | null,
  rollback: AppealReviewAction["guard"]["rollback"],
): AppealReviewAction {
  const id = `${appealId}:${kind}:${reviewerId}`;
  return {
    id,
    kind,
    appealId,
    reviewerId,
    message,
    guard: {
      confirmationRequired: true,
      reversible: true,
      confirmation: `confirm:${id}`,
      rollback,
    },
  };
}

function assertReviewer(reviewerId: string): void {
  if (!reviewerId.trim()) {
    throw new Error("Appeal reviewer id is required.");
  }
}
