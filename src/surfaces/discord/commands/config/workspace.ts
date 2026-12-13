import { ChannelType, MessageFlags, SlashCommandSubcommandBuilder } from 'discord.js';

import type { DiscordSubcommand } from '@/surfaces/discord/types';

// ? main and audit must be channels she could talk in, topics must be a
// ? forum. Threads inherit the parent mode, so a thread can never be main
// ? or audit, and forum posts inherit the forum mode.
const TEXT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement] as const;

function isTextChannelType(type: ChannelType): boolean {
  return type === ChannelType.GuildText || type === ChannelType.GuildAnnouncement;
}

export const configWorkspaceSubcommand: DiscordSubcommand = {
  data: new SlashCommandSubcommandBuilder()
    .setName('workspace')
    .setDescription('Register the private workspace of this server')
    .addChannelOption((option) =>
      option
        .setName('main')
        .setDescription('Main channel, where the continuous conversation lives')
        .addChannelTypes(...TEXT_CHANNEL_TYPES),
    )
    .addChannelOption((option) =>
      option
        .setName('topics')
        .setDescription('Topics forum, each subject is a post she answers in')
        .addChannelTypes(ChannelType.GuildForum),
    )
    .addChannelOption((option) =>
      option
        .setName('audit')
        .setDescription('Audit channel, recorded only, she never talks there')
        .addChannelTypes(...TEXT_CHANNEL_TYPES),
    )
    .addBooleanOption((option) => option.setName('off').setDescription('Unregister the workspace pointers of this server')),

  async execute(context, interaction) {
    if (!interaction.guildId) return;

    const main = interaction.options.getChannel('main');
    const topics = interaction.options.getChannel('topics');
    const audit = interaction.options.getChannel('audit');
    const off = interaction.options.getBoolean('off') ?? false;

    if (off && (main || topics || audit)) {
      await interaction.reply({
        content: 'Use off on its own, without main, topics or audit.',
        flags: MessageFlags.Ephemeral,
      });

      return;
    }

    if (off) {
      const existing = context.workspaces.get('discord', interaction.guildId);

      context.workspaces.remove('discord', interaction.guildId);

      await interaction.reply({
        content: existing
          ? `Workspace unregistered. <#${existing.mainChannelId}> keeps its personal mode, only the pointers were removed.`
          : 'No workspace was registered in this server.',
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });

      return;
    }

    if (main && !isTextChannelType(main.type)) {
      await interaction.reply({
        content: 'main must be a text channel, not a category, voice channel or thread.',
        flags: MessageFlags.Ephemeral,
      });

      return;
    }

    if (topics && topics.type !== ChannelType.GuildForum) {
      await interaction.reply({
        content: 'topics must be a forum channel, where each subject is a post.',
        flags: MessageFlags.Ephemeral,
      });

      return;
    }

    if (audit && !isTextChannelType(audit.type)) {
      await interaction.reply({
        content: 'audit must be a text channel, not a category, voice channel or thread.',
        flags: MessageFlags.Ephemeral,
      });

      return;
    }

    const existing = context.workspaces.get('discord', interaction.guildId);

    const mainChannelId = main?.id ?? existing?.mainChannelId;

    if (!mainChannelId) {
      await interaction.reply({
        content: 'No workspace registered yet. Run this with main first, topics and audit can come later.',
        flags: MessageFlags.Ephemeral,
      });

      return;
    }

    const topicsChannelId = topics?.id ?? existing?.topicsChannelId ?? null;
    const auditChannelId = audit?.id ?? existing?.auditChannelId ?? null;

    if (topicsChannelId && (topicsChannelId === mainChannelId || topicsChannelId === auditChannelId)) {
      await interaction.reply({
        content: 'topics cannot be the main or audit channel. It is its own forum.',
        flags: MessageFlags.Ephemeral,
      });

      return;
    }

    if (auditChannelId === mainChannelId) {
      await interaction.reply({
        content: 'audit cannot be the main channel. She talks in main and must stay silent in audit.',
        flags: MessageFlags.Ephemeral,
      });

      return;
    }

    const workspace = context.workspaces.set({
      surface: 'discord',
      guildId: interaction.guildId,
      mainChannelId,
      topicsChannelId: topics?.id,
      auditChannelId: audit?.id,
    });

    // ? The main channel of the private workspace is personal, always.
    // ? Registering is the one place workspace setup touches mode, and it
    // ? only ever sets the safe value, the same way /config channel does.
    const config = context.channelConfigs.set({
      surface: 'discord',
      guildId: interaction.guildId,
      channelId: workspace.mainChannelId,
      mode: 'personal',
    });

    context.configs.set(config.channelId, config);
    context.onChannelModeChange(config.channelId);

    // ? Forum posts are threads and inherit the forum mode, so topics is
    // ? personal too, or she would stay silent in every post.
    if (workspace.topicsChannelId) {
      const topicsConfig = context.channelConfigs.set({
        surface: 'discord',
        guildId: interaction.guildId,
        channelId: workspace.topicsChannelId,
        mode: 'personal',
      });

      context.configs.set(topicsConfig.channelId, topicsConfig);
      context.onChannelModeChange(topicsConfig.channelId);
    }

    const lines = [
      'Workspace registered for this server.',
      `main: <#${workspace.mainChannelId}> (personal)`,
      workspace.topicsChannelId ? `topics: <#${workspace.topicsChannelId}> (personal, posts inherit)` : 'topics: not set',
      workspace.auditChannelId ? `audit: <#${workspace.auditChannelId}> (no mode, she stays silent there)` : 'audit: not set',
    ];

    if (existing && existing.mainChannelId !== workspace.mainChannelId) {
      lines.push(
        `The old main <#${existing.mainChannelId}> keeps its personal mode. Change it with /config channel if it should go silent.`,
      );
    }

    if (existing?.topicsChannelId && existing.topicsChannelId !== workspace.topicsChannelId) {
      lines.push(
        `The old topics <#${existing.topicsChannelId}> keeps its personal mode. Change it with /config channel if it should go silent.`,
      );
    }

    // ? The audit channel gets no mode on purpose. If it somehow has one,
    // ? warn instead of silently removing it: mode changes are the owner's
    // ? explicit call through /config channel.
    if (workspace.auditChannelId) {
      const auditConfig = context.configs.get(workspace.auditChannelId);

      if (auditConfig) {
        lines.push(
          `Warning: audit <#${workspace.auditChannelId}> already has mode ${auditConfig.mode}, so she can talk there. Run /config channel mode:off in it to silence it.`,
        );
      }
    }

    await interaction.reply({ content: lines.join('\n'), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  },
};
