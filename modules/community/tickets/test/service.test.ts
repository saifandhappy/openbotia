import { describe, expect, it } from "vitest";

import { DEFAULT_TICKET_CONFIGURATION, MemoryTicketStore, TicketService } from "../src/index.js";
import type {
  Ticket,
  TicketConfiguration,
  TicketDiscordAdapter,
  TicketType,
} from "../src/index.js";

const target = { botId: "bot", guildId: "guild" };

class Discord implements TicketDiscordAdapter {
  readonly staff = new Set(["staff"]);
  captures = 0;
  accesses: Array<{ ticketId: string; opener: boolean }> = [];
  async isStaff(_target: unknown, memberId: string) {
    return this.staff.has(memberId);
  }
  async createSpace(_target: unknown, _type: TicketType, ticket: Ticket) {
    return `channel-${ticket.sequence}`;
  }
  async updateAccess(
    _target: unknown,
    ticket: Ticket,
    _type: TicketType,
    openerHasAccess: boolean,
  ) {
    this.accesses.push({ ticketId: ticket.id, opener: openerHasAccess });
  }
  async announceOpening() {
    return;
  }
  async deleteSpace() {
    return;
  }
  async captureTranscript() {
    this.captures += 1;
    return { document: '{"messages":[]}', objectKey: null };
  }
  async warnAutoclose() {
    return;
  }
}

function createService(config: Partial<TicketConfiguration> = {}) {
  const store = new MemoryTicketStore();
  const discord = new Discord();
  const service = new TicketService(
    store,
    { read: async () => ({ ...DEFAULT_TICKET_CONFIGURATION, ...config }) },
    { maximumPanels: async () => 10, maximumTypes: async () => 20 },
    discord,
  );
  return { store, discord, service };
}

async function createType(service: TicketService) {
  const panel = await service.createPanel(target, "Support");
  const type = await service.addType(target, panel.id, {
    name: "Help",
    staffRoleIds: ["staff-role"],
    categoryId: null,
    mode: "channel",
    form: [{ id: "summary", label: "Summary", required: true, maxLength: 200 }],
    openingScript: "",
    namingTemplate: "ticket-{ticket.id}",
    openLimit: 1,
  });
  return { panel, type };
}

describe("ticket service", () => {
  it("enforces forms and open limits", async () => {
    const { service } = createService();
    const { panel, type } = await createType(service);
    await expect(
      service.open(target, {
        panelId: panel.id,
        typeId: type.id,
        openerId: "member",
      }),
    ).rejects.toThrow("required");
    await service.open(target, {
      panelId: panel.id,
      typeId: type.id,
      openerId: "member",
      answers: { summary: "Need help" },
    });
    await expect(
      service.open(target, {
        panelId: panel.id,
        typeId: type.id,
        openerId: "member",
        answers: { summary: "Again" },
      }),
    ).rejects.toThrow("already");
  });

  it("claims, closes with an optional transcript and reopens", async () => {
    const { service, discord, store } = createService({ transcripts: true });
    const { panel, type } = await createType(service);
    const ticket = await service.open(target, {
      panelId: panel.id,
      typeId: type.id,
      openerId: "member",
      answers: { summary: "Need help" },
    });
    const claimed = await service.claim(target, ticket.id, "staff");
    expect(claimed.claimedBy).toBe("staff");
    const closed = await service.close(target, ticket.id, "staff", "Resolved");
    expect(closed.state).toBe("closed");
    expect(discord.captures).toBe(1);
    expect(await store.transcripts(target)).toHaveLength(1);
    const reopened = await service.reopen(target, ticket.id, "staff");
    expect(reopened.state).toBe("open");
  });
});
