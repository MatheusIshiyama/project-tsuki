import { guildDeleteEvent } from '@/surfaces/discord/events/guild-delete';
import { interactionCreateEvent } from '@/surfaces/discord/events/interaction-create';
import { messageCreateEvent } from '@/surfaces/discord/events/message-create';

import type { DiscordEvent } from '@/surfaces/discord/types';

export const DISCORD_EVENTS: DiscordEvent[] = [messageCreateEvent, interactionCreateEvent, guildDeleteEvent];
