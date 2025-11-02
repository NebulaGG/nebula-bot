const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { prisma } = require('../database');
const emojis = require('../config/emojis.json');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('comissões')
    .setDescription('[PUBLICO] Mostra as vendas realizadas com seu cupom')
    .setDMPermission(true),

  async execute(interaction) {
    // Verificar se é DM
    if (interaction.guild) {
      return; // Ignorar se não for DM
    }

    const userId = interaction.user.id;

    try {
      await interaction.deferReply();

      // Verificar se o usuário tem cupom
      const cupom = await prisma.cupom.findFirst({
        where: { usuarioId: userId }
      });

      if (!cupom) {
        const embed = new EmbedBuilder()
          .setColor('#FFFFFF')
          .setTitle(`<:xsAlert:1407828867514896525> Cupom Não Encontrado`)
          .setDescription('Você ainda não possui cupom. Use `/criar-cupom` para gerar o seu.')
          .setTimestamp();
        
        return await interaction.editReply({ embeds: [embed] });
      }

      // Mostrar estatísticas do cupom
      const embed = new EmbedBuilder()
        .setColor('#FFFFFF')
        .setTitle(`<:recrut2:1407825600999063574> Relatório de Comissões`)
        .setDescription(`Estatísticas do seu cupom: **${cupom.cupom}**`)
        .addFields(
          { name: 'Código do Cupom', value: `\`${cupom.cupom}\``, inline: true },
          { name: 'Desconto', value: `${cupom.desconto}% OFF`, inline: true },
          { name: 'Total de Vendas', value: `${cupom.vendas} vendas`, inline: true },
          { name: 'Valor Total Gerado', value: `R$ ${cupom.valorTotal.toFixed(2)}`, inline: true },
          { name: 'Comissão Estimada', value: `R$ ${(cupom.valorTotal * 0.1).toFixed(2)}`, inline: true },
          { name: 'Criado em', value: `<t:${Math.floor(cupom.criadoEm.getTime() / 1000)}:F>`, inline: true }
        )
        .setFooter({ text: 'Comissão calculada como 10% do valor total gerado' })
        .setTimestamp();

      // Se não há vendas, adicionar mensagem motivacional
      if (cupom.vendas === 0) {
        embed.addFields(
          { name: 'Dica', value: 'Compartilhe seu cupom com amigos para começar a ganhar comissões!', inline: false }
        );
      }
      
      await interaction.editReply({ embeds: [embed] });

    } catch (error) {
      console.error('Erro ao buscar comissões:', error);
      
      const embed = new EmbedBuilder()
        .setColor('#FF0000')
        .setTitle(`<:Cancel:1383102045451456572> Erro`)
        .setDescription('Ocorreu um erro ao buscar suas comissões. Tente novamente.')
        .setTimestamp();
      
      await interaction.editReply({ embeds: [embed] });
    }
  },
};