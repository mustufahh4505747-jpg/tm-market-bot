const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  PermissionsBitField,
  AttachmentBuilder,
  MessageFlags
} = require('discord.js');
const fs = require('fs');
const path = require('path');

function buildEmojiOption(guild, id, name, animated = false) {
  if (!id) return undefined;
  const cached = guild?.emojis?.cache?.get(id);
  if (cached) {
    return {
      id: cached.id,
      name: cached.name || name,
      animated: Boolean(cached.animated)
    };
  }
  return {
    id: String(id).trim(),
    name: String(name || 'emoji').trim(),
    animated: Boolean(animated)
  };
}

function buildSelectMenu(guild, includeEmojis = true) {
  const options = [
    {
      label: 'منتجات الدسكورد',
      description: 'منتجات وخدمات دسكورد بشكل عام',
      value: 'discord_products'
    },
    {
      label: 'الاشتراكات',
      description: 'لشراء وتفعيل جميع أنواع الاشتراكات الرقمية والمنصات',
      value: 'subscriptions'
    },
    {
      label: 'للصرف',
      description: 'خدمة صرف وتحويل العملات والرصيد الرقمي بسرعة وأمان',
      value: 'exchange'
    },
    {
      label: 'الدعم الفني و الاستفسار',
      description: 'للاستفسارات العامة، طلب أشياء أخرى، شكوى',
      value: 'support'
    },
    {
      label: 'تحديث القائمة',
      description: 'إعادة ضبط القائمة لاختيار قسم آخر',
      value: 'reset_menu'
    }
  ];

  if (includeEmojis) {
    options[0].emoji = buildEmojiOption(guild, '1583908390235541684', 'discord_products', true);
    options[1].emoji = buildEmojiOption(guild, '1583909596479619232', 'subscriptions', false);
    options[2].emoji = buildEmojiOption(guild, '1583909781515804722', 'exchange', false);
    options[3].emoji = buildEmojiOption(guild, '1583909887107272938', 'support', true);
    options[4].emoji = buildEmojiOption(guild, '1583910296798367824', 'refresh', false);
  }

  return new StringSelectMenuBuilder()
    .setCustomId('tm_ticket_select')
    .setPlaceholder('...اختر نوع التذكرة لفتحها')
    .addOptions(options);
}

async function safeReply(interaction, content) {
  const payload = { content, flags: MessageFlags.Ephemeral };
  if (interaction.replied || interaction.deferred) {
    await interaction.followUp(payload).catch(() => {});
  } else {
    await interaction.reply(payload).catch(() => {});
  }
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('order-ticket')
    .setDescription('إرسال لوحة فتح التذاكر والطلبات في الروم الحالي'),

  async execute(interaction) {
    if (!interaction.guild || !interaction.channel) {
      await safeReply(interaction, 'يجب استخدام هذا الأمر داخل روم في السيرفر.');
      return;
    }

    const memberPerms = interaction.memberPermissions ?? interaction.member?.permissions;
    const isAdmin = Boolean(
      memberPerms &&
        (memberPerms.has?.(PermissionsBitField.Flags.Administrator) ||
          memberPerms.has?.(PermissionsBitField.Flags.ManageGuild))
    );

    if (!isAdmin) {
      await safeReply(interaction, 'هذا الأمر مخصص للإدارة فقط.');
      return;
    }

    const botMember =
      interaction.guild.members.me ||
      (await interaction.guild.members.fetch(interaction.client.user.id).catch(() => null));

    if (botMember && typeof interaction.channel.permissionsFor === 'function') {
      const botPerms = interaction.channel.permissionsFor(botMember);
      if (
        botPerms &&
        (!botPerms.has(PermissionsBitField.Flags.ViewChannel) ||
          !botPerms.has(PermissionsBitField.Flags.SendMessages) ||
          !botPerms.has(PermissionsBitField.Flags.EmbedLinks))
      ) {
        await safeReply(
          interaction,
          'البوت لا يملك صلاحية (View Channel / Send Messages / Embed Links) في هذا الروم.'
        );
        return;
      }
    }

    const bannerPath = path.join(__dirname, '..', 'assets', 'ticket-banner.png');
    const bannerUrl = (process.env.TICKET_BANNER_URL || '').trim();
    const files = [];

    const embed = new EmbedBuilder()
      .setColor(0x1D6FE5)
      .setTitle('Support & Orders | مركز خدمة العملاء والطلبات')
      .setDescription(
        'أهلاً بك في قسم الدعم الفني والطلبات لـ **TM MARKET**.\n' +
        'لفتح تذكرة جديدة، اختر القسم المناسب من القائمة أدناه وسيتم الرد عليك من قبل فريقنا في أقرب وقت ممكن.\n\n' +
        '**ملاحظات مهمة قبل فتح التذكرة:**\n' +
        '• يُرجى الالتزام بقوانين السيرفر واحترام طاقم العمل.\n' +
        '• حدّد طلبك أو استفسارك بوضوح لتسريع الخدمة.\n' +
        '• يُمنع فتح تذكرة بدون سبب أو إزعاج الإدارة.'
      )
      .setFooter({ text: 'نظام التذاكر • TM MARKET' })
      .setTimestamp();

    if (bannerUrl) {
      embed.setImage(bannerUrl);
    } else if (fs.existsSync(bannerPath)) {
      files.push(new AttachmentBuilder(bannerPath, { name: 'ticket-banner.png' }));
      embed.setImage('attachment://ticket-banner.png');
    }

    const rowWithEmojis = new ActionRowBuilder().addComponents(
      buildSelectMenu(interaction.guild, true)
    );

    const basePayload = { embeds: [embed] };
    if (files.length > 0) {
      basePayload.files = files;
    }

    try {
      await interaction.channel.send({
        ...basePayload,
        components: [rowWithEmojis]
      });
      await safeReply(interaction, 'تم إرسال لوحة التذاكر بنجاح.');
    } catch (err) {
      const code = err?.code ?? err?.rawError?.code;

      // محاولة احتياطية بدون الإيموجيات المخصصة إذا رفضها Discord (50014)
      if (code === 50014) {
        try {
          const fallbackRow = new ActionRowBuilder().addComponents(
            buildSelectMenu(interaction.guild, false)
          );
          await interaction.channel.send({
            ...basePayload,
            components: [fallbackRow]
          });
          await safeReply(
            interaction,
            'تم إرسال اللوحة لكن بدون بعض الإيموجيات لأنها غير متاحة في كاش السيرفر أو التطبيق.'
          );
          return;
        } catch (fallbackErr) {
          console.error('order-ticket fallback error:', fallbackErr);
        }
      }

      console.error('order-ticket send error:', err);
      await safeReply(interaction, 'حدث خطأ أثناء إرسال لوحة التذاكر.');
    }
  }
};
