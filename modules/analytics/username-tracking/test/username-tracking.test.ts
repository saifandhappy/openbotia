import { describe, expect, it } from "vitest";

import {
  applyUsernameOptout,
  canStoreAvatar,
  canStoreUsername,
  delayedDroppedUsername,
  trackerAnnouncement,
} from "../src/index.js";

describe("username tracking", () => {
  it("stores nothing while the policy is off, even with a member opt-in", () => {
    expect(
      canStoreUsername(
        {
          policyReviewApproved: false,
          trackerEnabled: false,
          recordNameHistory: true,
          recordAvatarHistory: false,
          minimumDelayMs: 1,
          maximumDelayMs: 2,
        },
        { historyOptedIn: true, optedOut: false },
      ),
    ).toBe(false);
  });

  it("posts a deterministic delayed value with no member identity", () => {
    const job = delayedDroppedUsername(
      {
        memberId: "private-member",
        oldUsername: "tiny",
        newUsername: "new",
        changedAt: new Date(0),
      },
      "channel",
      { maximumLength: 4 },
      {
        policyReviewApproved: true,
        trackerEnabled: true,
        recordNameHistory: false,
        recordAvatarHistory: false,
        minimumDelayMs: 120_000,
        maximumDelayMs: 300_000,
      },
    );
    expect(job).toBeDefined();
    expect(trackerAnnouncement(job!)).toEqual({
      kind: "username-channel",
      value: "tiny",
    });
    expect(JSON.stringify(trackerAnnouncement(job!))).not.toContain("private-member");
  });

  it("opt-out deletes existing rows immediately and avatar storage also needs a provider", () => {
    const result = applyUsernameOptout(
      { historyOptedIn: true, optedOut: false },
      [
        { memberId: "member", value: "old" },
        { memberId: "other", value: "keep" },
      ],
      "member",
    );
    expect(result.preference).toEqual({ historyOptedIn: false, optedOut: true });
    expect(result.retainedRows).toEqual([{ memberId: "other", value: "keep" }]);
    expect(
      canStoreAvatar(
        {
          policyReviewApproved: true,
          trackerEnabled: false,
          recordNameHistory: false,
          recordAvatarHistory: true,
          minimumDelayMs: 1,
          maximumDelayMs: 2,
        },
        { historyOptedIn: true, optedOut: false },
        undefined,
      ),
    ).toBe(false);
    expect(
      canStoreAvatar(
        {
          policyReviewApproved: true,
          trackerEnabled: false,
          recordNameHistory: false,
          recordAvatarHistory: true,
          minimumDelayMs: 1,
          maximumDelayMs: 2,
        },
        { historyOptedIn: true, optedOut: false },
        {
          configured: () => true,
          storeAvatar: async () => "object",
        },
      ),
    ).toBe(true);
  });
});
