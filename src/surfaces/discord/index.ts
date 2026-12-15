import { Client } from 'discord.js';

import { logger } from '@/core/logger';
import { DISCORD_COMMANDS } from '@/surfaces/discord/commands';
import { DISCORD_CLIENT_OPTIONS } from '@/surfaces/discord/config';
import { DISCORD_EVENTS } from '@/surfaces/discord/events';
import { DiscordVoice } from '@/surfaces/discord/voice';

import type { ChannelConfig } from '@/database/types';
import type { DiscordContext, DiscordSurfaceOptions } from '@/surfaces/discord/types';
import type { MessageHandler, Surface, SurfaceCapabilities } from '@/surfaces/types';

export class DiscordSurface implements Surface {
  readonly name = 'discord';

  readonly capabilities: SurfaceCapabilities = {
    voiceIn: true,
    voiceOut: true,
    textIn: true,
    textOut: true,
  };

  private readonly client: Client;
  private readonly options: DiscordSurfaceOptions;
  private readonly configs = new Map<string, ChannelConfig>();
  private readonly voice: DiscordVoice;

  constructor(options: DiscordSurfaceOptions) {
    this.options = options;

    for (const config of options.channelConfigs.list(this.name)) {
      this.configs.set(config.channelId, config);
    }

    // ? Nothing reads the workspace for behavior yet. This line is the proof
    // ? she wakes up knowing where home is, and what the tools step builds on.
    const workspaces = options.workspaces.list(this.name);

    if (workspaces.length === 0) {
      logger.info('No workspace registered yet', { tag: 'discord' });
    }

    for (const workspace of workspaces) {
      logger.info(
        `Workspace loaded: guild ${workspace.guildId}, main ${workspace.mainChannelId}, topics ${workspace.topicsChannelId ?? 'not set'}, audit ${workspace.auditChannelId ?? 'not set'}`,
        { tag: 'discord' },
      );
    }

    this.voice = new DiscordVoice({
      ownerId: options.ownerId,
      characterName: options.characterName,
      language: options.language,
      stt: options.stt,
      judge: options.judge,
      tts: options.tts,
      speechPreparer: options.speechPreparer,
      voiceId: options.voiceId,
    });

    this.client = new Client(DISCORD_CLIENT_OPTIONS);
  }

  async start(handler: MessageHandler): Promise<void> {
    this.voice.setHandler(handler);
    const context: DiscordContext = {
      client: this.client,
      ownerId: this.options.ownerId,
      characterName: this.options.characterName,
      channelConfigs: this.options.channelConfigs,
      workspaces: this.options.workspaces,
      voiceChannels: this.options.voiceChannels,
      configs: this.configs,
      cooldowns: new Map(),
      autoJoinVoice: this.options.autoJoinVoice,
      voice: this.voice,
      handler,
      onChannelModeChange: this.options.onChannelModeChange,
      onReflectRequest: this.options.onReflectRequest,
    };

    for (const event of DISCORD_EVENTS) event.register(context);

    await this.client.login(this.options.token);

    await this.client.application?.commands.set(DISCORD_COMMANDS.map((command) => command.data.toJSON()));

    logger.success('Connected to Discord', { tag: 'discord' });
  }

  async stop(): Promise<void> {
    this.voice.stopAll();

    await this.client.destroy();
  }
}
