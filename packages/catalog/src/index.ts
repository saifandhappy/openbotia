import type { ModuleManifest } from "@openbotia/core";

import { activityStatsManifest } from "@openbotia/activity-stats";
import { afkManifest } from "@openbotia/afk";
import { afkCardsManifest } from "@openbotia/afk-cards";
import { aiChatbotManifest } from "@openbotia/ai-chatbot";
import { antinukeManifest } from "@openbotia/antinuke";
import { antiraidManifest } from "@openbotia/antiraid";
import { assistantManifest } from "@openbotia/assistant";
import { autoRolesManifest } from "@openbotia/auto-roles";
import { autoThreadManifest } from "@openbotia/auto-thread";
import { automodManifest } from "@openbotia/automod";
import { autopfpManifest } from "@openbotia/autopfp";
import { backupsManifest } from "@openbotia/backups";
import { banAppealsManifest } from "@openbotia/ban-appeals";
import { boosterRolesManifest } from "@openbotia/booster-roles";
import { bumpReminderManifest } from "@openbotia/bump-reminder";
import { commandAliasesManifest } from "@openbotia/command-aliases";
import { commandPermissionsManifest } from "@openbotia/command-permissions";
import { communityUtilityManifest } from "@openbotia/community-utility";
import { confessionsManifest } from "@openbotia/confessions";
import { configureManifest } from "@openbotia/configure";
import { counterChannelsManifest } from "@openbotia/counter-channels";
import { countingManifest } from "@openbotia/counting";
import { customScriptsManifest } from "@openbotia/custom-scripts";
import { customizationManifest } from "@openbotia/customization";
import { discoveryManifest } from "@openbotia/discovery";
import { economyManifest } from "@openbotia/economy";
import { embedsManifest } from "@openbotia/embeds";
import { fakePermissionsManifest } from "@openbotia/fake-permissions";
import { funGamesManifest } from "@openbotia/fun-games";
import { giveawaysManifest } from "@openbotia/giveaways";
import { honeypotManifest } from "@openbotia/honeypot";
import { imageEditingManifest } from "@openbotia/image-editing";
import { infoManifest } from "@openbotia/info";
import { informationManifest } from "@openbotia/information";
import { inviteTrackingManifest } from "@openbotia/invite-tracking";
import { lastFmManifest } from "@openbotia/lastfm";
import { levelsManifest } from "@openbotia/levels";
import { loggingManifest } from "@openbotia/logging";
import { moderationManifest } from "@openbotia/moderation";
import { musicManifest } from "@openbotia/music";
import { partnerTrackingManifest } from "@openbotia/partner-tracking";
import { reactionRolesManifest } from "@openbotia/reaction-roles";
import { receiptsManifest } from "@openbotia/receipts";
import { reskinManifest } from "@openbotia/reskin";
import { respondersManifest } from "@openbotia/responders";
import { retentionManifest } from "@openbotia/retention";
import { scheduledPostsManifest } from "@openbotia/scheduled-posts";
import { securityAuditManifest } from "@openbotia/security-audit";
import { setupManifest } from "@openbotia/setup";
import { snipeManifest } from "@openbotia/snipe";
import { socialsManifest } from "@openbotia/socials";
import { starboardManifest } from "@openbotia/starboard";
import { stickyMessagesManifest } from "@openbotia/sticky-messages";
import { streaksManifest } from "@openbotia/streaks";
import { swearJarManifest } from "@openbotia/swear-jar";
import { systemMessagesManifest } from "@openbotia/system-messages";
import { tagsManifest } from "@openbotia/tags";
import { ticketsManifest } from "@openbotia/tickets";
import { usernameTrackingManifest } from "@openbotia/username-tracking";
import { utilityManifest } from "@openbotia/utility";
import { uwulockManifest } from "@openbotia/uwulock";
import { vanityManifest } from "@openbotia/vanity";
import { verificationRecoveryManifest } from "@openbotia/verification-recovery";
import { voiceMasterManifest } from "@openbotia/voicemaster";
import { webhooksManifest } from "@openbotia/webhooks";
import { whiteLabelManifest } from "@openbotia/white-label";
import { workflowsManifest } from "@openbotia/workflows";
import { wrappedManifest } from "@openbotia/wrapped";

export const openBotiaManifests: readonly ModuleManifest[] = [
  infoManifest,
  informationManifest,
  setupManifest,
  configureManifest,
  moderationManifest,
  antinukeManifest,
  antiraidManifest,
  automodManifest,
  fakePermissionsManifest,
  honeypotManifest,
  verificationRecoveryManifest,
  banAppealsManifest,
  securityAuditManifest,
  backupsManifest,
  workflowsManifest,
  autoRolesManifest,
  systemMessagesManifest,
  loggingManifest,
  commandPermissionsManifest,
  commandAliasesManifest,
  embedsManifest,
  tagsManifest,
  customScriptsManifest,
  respondersManifest,
  stickyMessagesManifest,
  scheduledPostsManifest,
  autoThreadManifest,
  webhooksManifest,
  giveawaysManifest,
  countingManifest,
  counterChannelsManifest,
  communityUtilityManifest,
  utilityManifest,
  snipeManifest,
  afkManifest,
  afkCardsManifest,
  levelsManifest,
  starboardManifest,
  voiceMasterManifest,
  ticketsManifest,
  confessionsManifest,
  bumpReminderManifest,
  inviteTrackingManifest,
  boosterRolesManifest,
  reactionRolesManifest,
  vanityManifest,
  customizationManifest,
  activityStatsManifest,
  streaksManifest,
  retentionManifest,
  funGamesManifest,
  imageEditingManifest,
  musicManifest,
  lastFmManifest,
  socialsManifest,
  economyManifest,
  swearJarManifest,
  partnerTrackingManifest,
  autopfpManifest,
  usernameTrackingManifest,
  uwulockManifest,
  reskinManifest,
  aiChatbotManifest,
  receiptsManifest,
  wrappedManifest,
  assistantManifest,
  whiteLabelManifest,
  discoveryManifest,
];
