import { Client, Events } from 'discord.js';

import { logger } from '@/core/logger';
import { DISCORD_CLIENT_OPTIONS } from '@/surfaces/discord/config';

import type { IncomingMessage, Mode } from '@/core/types';
import type { DiscordSurfaceOptions } from '@/surfaces/discord/types';
import type { MessageHandler, Surface, SurfaceCapabilities } from '@/surfaces/types';
import type { Message } from 'discord.js';

export class DiscordSurface implements Surface {
  readonly name = 'discord';
  readonly mode: Mode = 'personal';

  readonly capabilities: SurfaceCapabilities = {
    voiceIn: false,
    voiceOut: false,
    textIn: true,
    textOut: true,
  };

  private readonly client: Client;

  private readonly ownerId: string;
  private readonly token: string;

  constructor(options: DiscordSurfaceOptions) {
    this.ownerId = options.ownerId;
    this.token = options.token;

    this.client = new Client(DISCORD_CLIENT_OPTIONS);
  }

  async start(handler: MessageHandler): Promise<void> {
    this.client.on(Events.MessageCreate, (message) => {
      if (message.author.bot) return;

      if (message.author.id !== this.ownerId) return;

      void this.processMessage(handler, message);
    });

    await this.client.login(this.token);

    logger.success('Connected to Discord', { tag: 'discord' });
  }

  async stop(): Promise<void> {
    await this.client.destroy();
  }

  private async processMessage(handler: MessageHandler, message: Message): Promise<void> {
    const incoming: IncomingMessage = {
      surface: this.name,
      conversationId: message.channelId,
      mode: this.mode,
      author: {
        id: message.author.id,
        displayName: message.author.displayName,
        isOwner: true,
      },
      text: message.content,
      priority: 10,
      receivedAt: new Date(),
    };

    try {
      const response = await handler(incoming);

      if (response.speech) await message.reply(response.speech);
    } catch (error) {
      logger.error('Failed to handle Discord message', { tag: 'discord', data: error });
    }
  }
}
