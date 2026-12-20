import { createHash } from "node:crypto";

export type ProviderTerms = "official-api" | "public-feed" | "operator-library";
export type InteractionPrivacy = "public" | "private" | "anonymous";
export type RpsChoice = "rock" | "paper" | "scissors";

export interface GifProvider {
  readonly descriptor: {
    name: string;
    kind: "gif-source";
    terms: ProviderTerms;
    requirements: readonly string[];
  };
  pick(action: string): Promise<{ url: string; attribution: string } | undefined>;
}

export interface WordListProvider {
  readonly descriptor: {
    name: string;
    kind: "word-list";
    terms: "operator-library";
    licence: string;
  };
  has(language: string, word: string): Promise<boolean>;
}

export interface QuoteImageJob {
  id: string;
  text: string;
  authorName: string;
  avatarUrl: string;
  jumpUrl: string;
}

export interface MediaJobQueue {
  enqueue(job: QuoteImageJob): Promise<void>;
}

export interface TicTacToeGame {
  id: string;
  channelId: string;
  kind: "tic-tac-toe";
  players: readonly [string, string];
  board: readonly (string | null)[];
  turn: 0 | 1;
  status: "waiting" | "active" | "finished";
  expiresAt: Date;
  winner?: string;
}

export interface FamilyLink {
  parentId: string;
  childId: string;
}

export interface PartnerLink {
  leftId: string;
  rightId: string;
}

export interface FamilyProposal {
  id: string;
  kind: "marriage" | "adoption";
  proposerId: string;
  targetId: string;
  expiresAt: Date;
}

export interface InteractionRecord {
  botId: string;
  guildId: string;
  actorId: string;
  targetId: string;
  action: string;
}

export interface InteractionPrivacyRule {
  memberId: string;
  privacy: InteractionPrivacy;
  blockedMemberIds: readonly string[];
}

export interface BlackTeaState {
  players: readonly string[];
  activePlayer: string;
  letters: string;
  lives: Readonly<Record<string, number>>;
  usedWords: readonly string[];
}
const PROPOSAL_WINDOW_MS = 10 * 60_000;

export function hashNumber(input: string, maximumExclusive: number): number {
  if (!Number.isInteger(maximumExclusive) || maximumExclusive <= 0) {
    throw new Error("maximumExclusive must be a positive integer.");
  }
  const hash = createHash("sha256").update(input).digest();
  return hash.readUInt32BE(0) % maximumExclusive;
}

export function stableScore(leftId: string, rightId: string, day: string): number {
  const ids = [leftId, rightId].sort();
  return hashNumber(`${day}:${ids[0]}:${ids[1]}`, 101);
}

export function seededChoice<T>(items: readonly T[], seed: string): T {
  if (items.length === 0) {
    throw new Error("Cannot choose from an empty list.");
  }
  return items[hashNumber(seed, items.length)]!;
}

export function parseDice(input: string): { count: number; sides: number; modifier: number } {
  const match = /^(\d{1,2})d(\d{1,3})([+-]\d{1,4})?$/i.exec(input.trim());
  if (!match) {
    throw new Error("Dice must look like 2d6+1.");
  }
  const count = Number(match[1]);
  const sides = Number(match[2]);
  const modifier = match[3] ? Number(match[3]) : 0;
  if (count < 1 || count > 50 || sides < 2 || sides > 1_000) {
    throw new Error("Dice limits exceeded.");
  }
  return { count, sides, modifier };
}

export function rollDice(
  notation: string,
  seed: string,
): { rolls: readonly number[]; total: number } {
  const { count, sides, modifier } = parseDice(notation);
  const rolls = Array.from(
    { length: count },
    (_, index) => hashNumber(`${seed}:${index}`, sides) + 1,
  );
  return { rolls, total: rolls.reduce((sum, roll) => sum + roll, modifier) };
}

export function rpsWinner(left: RpsChoice, right: RpsChoice): "left" | "right" | "draw" {
  if (left === right) {
    return "draw";
  }
  const beats: Record<RpsChoice, RpsChoice> = {
    rock: "scissors",
    paper: "rock",
    scissors: "paper",
  };
  return beats[left] === right ? "left" : "right";
}

export function startTicTacToe(
  id: string,
  channelId: string,
  players: readonly [string, string],
  now: Date,
): TicTacToeGame {
  return {
    id,
    channelId,
    kind: "tic-tac-toe",
    players: [...players],
    board: Array.from({ length: 9 }, () => null),
    turn: 0,
    status: "active",
    expiresAt: new Date(now.getTime() + 120_000),
  };
}

export function moveTicTacToe(
  game: TicTacToeGame,
  memberId: string,
  cell: number,
  now: Date,
): TicTacToeGame {
  if (game.status !== "active") {
    throw new Error("This game has finished.");
  }
  if (now > game.expiresAt) {
    return { ...game, status: "finished" };
  }
  if (game.players[game.turn] !== memberId) {
    throw new Error("It is the other player's turn.");
  }
  if (!Number.isInteger(cell) || cell < 0 || cell > 8 || game.board[cell] !== null) {
    throw new Error("Choose an empty board position.");
  }
  const board = [...game.board];
  board[cell] = game.players[game.turn];
  const winner = winningMark(board);
  const finished = winner !== undefined || board.every((position) => position !== null);
  return {
    ...game,
    board,
    turn: game.turn === 0 ? 1 : 0,
    status: finished ? "finished" : "active",
    expiresAt: new Date(now.getTime() + 120_000),
    ...(winner === undefined ? {} : { winner }),
  };
}

export class ChannelGameCoordinator {
  private readonly games = new Map<string, TicTacToeGame>();

  start(game: TicTacToeGame): TicTacToeGame {
    const current = this.games.get(game.channelId);
    if (current && current.status !== "finished") {
      throw new Error(`A game is already running: ${current.id}`);
    }
    this.games.set(game.channelId, cloneTicTacToe(game));
    return cloneTicTacToe(game);
  }

  set(game: TicTacToeGame): TicTacToeGame {
    this.games.set(game.channelId, cloneTicTacToe(game));
    return cloneTicTacToe(game);
  }

  get(channelId: string): TicTacToeGame | undefined {
    const value = this.games.get(channelId);
    return value ? cloneTicTacToe(value) : undefined;
  }
}

export function createProposal(
  id: string,
  kind: FamilyProposal["kind"],
  proposerId: string,
  targetId: string,
  now: Date,
): FamilyProposal {
  if (proposerId === targetId) {
    throw new Error("A member cannot propose to themselves.");
  }
  return {
    id,
    kind,
    proposerId,
    targetId,
    expiresAt: new Date(now.getTime() + PROPOSAL_WINDOW_MS),
  };
}

export function acceptProposal(
  proposal: FamilyProposal,
  acceptingMemberId: string,
  now: Date,
): FamilyProposal {
  if (proposal.targetId !== acceptingMemberId) {
    throw new Error("Only the invited member may accept.");
  }
  if (now > proposal.expiresAt) {
    throw new Error("The proposal has expired.");
  }
  return { ...proposal, expiresAt: new Date(proposal.expiresAt) };
}

export function validateParentLink(
  links: readonly FamilyLink[],
  parentId: string,
  childId: string,
  childLimit: number,
): { accepted: boolean; reason?: string } {
  if (parentId === childId) {
    return { accepted: false, reason: "Self links are not allowed." };
  }
  if (links.some((link) => link.parentId === parentId && link.childId === childId)) {
    return { accepted: false, reason: "That family link already exists." };
  }
  if (links.filter((link) => link.parentId === parentId).length >= childLimit) {
    return { accepted: false, reason: "The child limit has been reached." };
  }
  const graph = new Map<string, string[]>();
  for (const link of links) {
    graph.set(link.parentId, [...(graph.get(link.parentId) ?? []), link.childId]);
  }
  if (pathExists(graph, childId, parentId)) {
    return { accepted: false, reason: "That link would create a cycle." };
  }
  return { accepted: true };
}

export function validatePartnerLink(
  links: readonly PartnerLink[],
  leftId: string,
  rightId: string,
): { accepted: boolean; reason?: string } {
  if (leftId === rightId) {
    return { accepted: false, reason: "Self partnerships are not allowed." };
  }
  if (
    links.some(
      (link) =>
        link.leftId === leftId ||
        link.rightId === leftId ||
        link.leftId === rightId ||
        link.rightId === rightId,
    )
  ) {
    return { accepted: false, reason: "A member already has a partner." };
  }
  return { accepted: true };
}

export function recordInteraction(
  record: InteractionRecord,
  targetRule: InteractionPrivacyRule,
): InteractionRecord | undefined {
  if (targetRule.memberId !== record.targetId) {
    throw new Error("Target privacy rule does not match the interaction target.");
  }
  if (targetRule.blockedMemberIds.includes(record.actorId)) {
    return undefined;
  }
  return { ...record };
}

export function visibleInteractionCount(
  count: number,
  viewerId: string,
  actorId: string,
  rule: InteractionPrivacyRule,
): number | "hidden" {
  if (rule.privacy === "private" && viewerId !== actorId) {
    return "hidden";
  }
  if (rule.privacy === "anonymous") {
    return viewerId === actorId ? "hidden" : count;
  }
  return count;
}

export async function blackTeaTurn(
  state: BlackTeaState,
  playerId: string,
  word: string,
  language: string,
  dictionary: WordListProvider,
): Promise<{ state: BlackTeaState; accepted: boolean; correctPlayer?: string }> {
  if (state.activePlayer !== playerId) {
    throw new Error("It is not this player's turn.");
  }
  const normalized = word.normalize("NFKC").trim().toLocaleLowerCase(language);
  const accepted =
    normalized.includes(state.letters.toLocaleLowerCase(language)) &&
    !state.usedWords.includes(normalized) &&
    (await dictionary.has(language, normalized));
  const lives = { ...state.lives };
  if (!accepted) {
    lives[playerId] = Math.max(0, (lives[playerId] ?? 0) - 1);
  }
  const surviving = state.players.filter((player) => (lives[player] ?? 0) > 0);
  const currentIndex = state.players.indexOf(playerId);
  const next =
    [...state.players.slice(currentIndex + 1), ...state.players.slice(0, currentIndex + 1)].find(
      (player) => (lives[player] ?? 0) > 0,
    ) ?? playerId;
  const nextState: BlackTeaState = {
    ...state,
    lives,
    activePlayer: next,
    usedWords: accepted ? [...state.usedWords, normalized] : [...state.usedWords],
  };
  return {
    state: nextState,
    accepted,
    ...(surviving.length === 1 ? { correctPlayer: surviving[0] } : {}),
  };
}

export function fruitPickerGrid(
  options: readonly string[],
  target: string,
  seed: string,
): readonly string[] {
  const grid = [...new Set(options)];
  if (!grid.includes(target)) {
    throw new Error("The target must be one of the options.");
  }
  for (let index = grid.length - 1; index > 0; index -= 1) {
    const swap = hashNumber(`${seed}:${index}`, index + 1);
    [grid[index], grid[swap]] = [grid[swap]!, grid[index]!];
  }
  return grid;
}

export async function interactionGif(
  provider: GifProvider | undefined,
  action: string,
): Promise<{ url?: string; attribution?: string; configured: boolean }> {
  if (!provider) {
    return { configured: false };
  }
  const picked = await provider.pick(action);
  if (!picked) {
    return { configured: false };
  }
  return { ...picked, configured: true };
}

function winningMark(board: readonly (string | null)[]): string | undefined {
  const lines = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6],
  ] as const;
  for (const [a, b, c] of lines) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return board[a]!;
    }
  }
  return undefined;
}

function pathExists(
  graph: ReadonlyMap<string, readonly string[]>,
  from: string,
  target: string,
): boolean {
  const pending = [from];
  const seen = new Set<string>();
  while (pending.length > 0) {
    const current = pending.pop()!;
    if (current === target) {
      return true;
    }
    if (seen.has(current)) {
      continue;
    }
    seen.add(current);
    pending.push(...(graph.get(current) ?? []));
  }
  return false;
}

function cloneTicTacToe(game: TicTacToeGame): TicTacToeGame {
  const clone: TicTacToeGame = {
    ...game,
    players: [...game.players],
    board: [...game.board],
    expiresAt: new Date(game.expiresAt),
  };
  if (game.winner === undefined) {
    delete clone.winner;
  } else {
    clone.winner = game.winner;
  }
  return clone;
}
