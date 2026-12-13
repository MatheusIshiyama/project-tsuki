import { clientReadyEvent } from '@/surfaces/discord/events/client-ready';
import { guildDeleteEvent } from '@/surfaces/discord/events/guild-delete';
import { interactionCreateEvent } from '@/surfaces/discord/events/interaction-create';
import { messageCreateEvent } from '@/surfaces/discord/events/message-create';
import { voiceStateUpdateEvent } from '@/surfaces/discord/events/voice-state-update';

import type { DiscordEvent } from '@/surfaces/discord/types';

export const DISCORD_EVENTS: DiscordEvent[] = [
  clientReadyEvent,
  messageCreateEvent,
  interactionCreateEvent,
  guildDeleteEvent,
  voiceStateUpdateEvent,
];
