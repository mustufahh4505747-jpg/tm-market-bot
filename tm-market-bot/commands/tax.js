const { SlashCommandBuilder } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('tax')
    .setDescription('حساب ضريبة ProBot (يدعم 10k و 1m)')
    .addStringOption(o =>
      o.setName('amount').setDescription('المبلغ المطلوب وصوله').setRequired(true)
    ),

  async execute(interaction, _client, { calcProBotTax, parseAmount }) {
    const raw = interaction.options.getString('amount', true);
    const amount = parseAmount(raw);
    if (!amount) {
      return interaction.reply({ content: 'اكتب رقم صحيح مثل 5000 أو 10k.', ephemeral: true });
    }
    const { tax, totalToSend } = calcProBotTax(amount);
    await interaction.reply({
      content: `المطلوب: **${amount.toLocaleString()}** | الضريبة: **${tax.toLocaleString()}** | أرسل: \`${totalToSend}\``,
      ephemeral: true
    });
  }
};