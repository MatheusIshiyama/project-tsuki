import { GatewayIntentBits, Partials } from 'discord.js';

import type { ClientOptions } from 'discord.js';

export const DISCORD_CLIENT_OPTIONS: ClientOptions = {
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.DirectMessages],
  partials: [Partials.Channel],
};
