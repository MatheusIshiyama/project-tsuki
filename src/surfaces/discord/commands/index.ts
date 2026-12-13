import { configCommand } from '@/surfaces/discord/commands/config';
import { voiceCommand } from '@/surfaces/discord/commands/voice';

import type { DiscordCommand } from '@/surfaces/discord/types';

export const DISCORD_COMMANDS: DiscordCommand[] = [configCommand, voiceCommand];
