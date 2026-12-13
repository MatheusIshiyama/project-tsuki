import { GatewayIntentBits, Partials } from 'discord.js';

import type { ClientOptions } from 'discord.js';

export const DISCORD_CLIENT_OPTIONS: ClientOptions = {
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildVoiceStates,
  ],
  partials: [Partials.Channel],
};

export const DISCORD_PUBLIC_COOLDOWN_MS = 5_000;
