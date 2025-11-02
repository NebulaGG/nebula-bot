const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { prisma } = require('../database');
const emojis = require('../config/emojis.json');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('criar-cupom')
    .setDescription('[PUBLICO] Cria um cupom de desconto personalizado')
    .setDMPermission(true),

  async execute(interaction) {
    // Verificar se é DM
    if (interaction.guild) {
      return; // Ignorar se não for DM
    }

    const userId = interaction.user.id;

    try {
      // Verificar se a interação ainda é válida antes de defer
      if (interaction.replied || interaction.deferred) {
        console.log(`[DEBUG] Interação já foi respondida ou deferida para usuário: ${interaction.user.username}`);
        return;
      }

      await interaction.deferReply({ ephemeral: true });

      console.log(`[DEBUG] Iniciando criação de cupom para usuário: ${interaction.user.username} (ID: ${interaction.user.id})`);
      
      // Adicionar timeout para evitar que a interação expire
      const startTime = Date.now();
      const maxProcessingTime = 14000; // 14 segundos (limite do Discord é 15s)
      
      // Verificar se o usuário já tem cupom
      const cupomExistente = await prisma.cupom.findFirst({
        where: { usuarioId: userId }
      });
      
      console.log(`[DEBUG] Cupom existente encontrado:`, cupomExistente ? 'Sim' : 'Não');

      if (cupomExistente) {
        const embed = new EmbedBuilder()
          .setColor('#FFFFFF')
          .setTitle(`${emojis.warning || '<:xsAlert:1407828867514896525>'} Cupom Já Existe`)
          .setDescription(`Você já possui um cupom: **${cupomExistente.cupom}**\nDesconto: **10% OFF**`)
          .setTimestamp();
        
        // Verificar se ainda podemos responder
        if (!interaction.replied && interaction.deferred) {
          return await interaction.editReply({ embeds: [embed] });
        }
        return;
      }

      // Gerar código do cupom automaticamente
      // Substituir símbolos por números para evitar problemas
      const username = interaction.user.username.toUpperCase()
        .replace(/[^A-Z0-9]/g, '') // Remove caracteres especiais
        .replace(/[ÀÁÂÃÄÅ]/g, '4') // Substitui acentos de A por 4
        .replace(/[ÈÉÊË]/g, '3') // Substitui acentos de E por 3
        .replace(/[ÌÍÎÏ]/g, '1') // Substitui acentos de I por 1
        .replace(/[ÒÓÔÕÖ]/g, '0') // Substitui acentos de O por 0
        .replace(/[ÙÚÛÜ]/g, '7') // Substitui acentos de U por 7
        .replace(/Ç/g, '5') // Substitui Ç por 5
        .replace(/Ñ/g, '6') // Substitui Ñ por 6
        .replace(/[^A-Z0-9]/g, ''); // Remove qualquer caractere restante que não seja letra ou número
      
      console.log(`[DEBUG] Nome original: ${username}`);
      
      // Se o username ficar vazio ou muito curto, usar um padrão
      const finalUsername = username.length >= 3 ? username.substring(0, 8) : 'USER' + Math.floor(Math.random() * 100);
      
      console.log(`[DEBUG] Nome após processamento: ${finalUsername}`);
      
      const randomNum = Math.floor(Math.random() * 1000).toString().padStart(3, '0');
      const codigoCupom = `${finalUsername}${randomNum}`;

      // Verificar se ainda temos tempo para processar
      if (Date.now() - startTime > maxProcessingTime) {
        console.log(`[DEBUG] Timeout: Processamento excedeu limite de tempo`);
        throw new Error('Processamento demorou muito tempo');
      }

      // Verificar se o código já existe (improvável, mas por segurança)
      console.log(`[DEBUG] Iniciando geração de cupom único...`);
      
      let tentativas = 0;
      let cupomFinal = codigoCupom;
      
      while (tentativas < 3) { // Reduzir tentativas para evitar timeout
        // Verificar tempo novamente
        if (Date.now() - startTime > maxProcessingTime) {
          console.log(`[DEBUG] Timeout durante geração de cupom`);
          throw new Error('Processamento demorou muito tempo');
        }

        const cupomExiste = await prisma.cupom.findUnique({
          where: { cupom: cupomFinal }
        });
        
        console.log(`[DEBUG] Tentativa ${tentativas + 1}: Cupom gerado: ${cupomFinal}`);
        console.log(`[DEBUG] Cupom já existe no banco:`, cupomExiste ? 'Sim' : 'Não');
        
        if (!cupomExiste) {
          break;
        }
        
        tentativas++;
        const novoNum = Math.floor(Math.random() * 1000).toString().padStart(3, '0');
        cupomFinal = `${finalUsername}${novoNum}`;
      }

      // Verificar tempo antes de criar no banco
      if (Date.now() - startTime > maxProcessingTime) {
        console.log(`[DEBUG] Timeout antes de criar cupom no banco`);
        throw new Error('Processamento demorou muito tempo');
      }

      // Criar o cupom no banco
      console.log(`[DEBUG] Criando cupom no banco de dados...`);
      
      const novoCupom = await prisma.cupom.create({
        data: {
          usuarioId: userId,
          cupom: cupomFinal,
          desconto: 10
        }
      });
      
      console.log(`[DEBUG] Cupom criado com sucesso:`, {
        id: novoCupom.id,
        cupom: novoCupom.cupom,
        desconto: novoCupom.desconto,
        usuarioId: novoCupom.usuarioId
      });

      // Resposta de sucesso
      const embed = new EmbedBuilder()
        .setColor('#FFFFFF')
        .setTitle(`${emojis.success || '<:Check:1383102071611588680>'} Cupom criado com sucesso!`)
        .setDescription(`Seu cupom: **${novoCupom.cupom}**\nDesconto: **10% OFF**`)
        .addFields(
          { name: 'Como usar', value: 'Compartilhe seu cupom com outros usuários para ganhar comissões!', inline: false },
          { name: 'Acompanhar vendas', value: 'Use `/comissões` para ver suas vendas', inline: false }
        )
        .setTimestamp();
      
      // Verificar se ainda podemos responder
      if (!interaction.replied && interaction.deferred) {
        await interaction.editReply({ embeds: [embed] });
      }

    } catch (error) {
      console.error(`[DEBUG] Erro ao criar cupom para usuário ${interaction.user.username}:`, {
        error: error.message,
        stack: error.stack,
        userId: interaction.user.id,
        username: interaction.user.username
      });
      
      const embed = new EmbedBuilder()
        .setColor('#FF0000')
        .setTitle(`${emojis.error || '<:Cancel:1383102045451456572>'} Erro`)
        .setDescription('Ocorreu um erro ao criar seu cupom. Tente novamente.')
        .setTimestamp();
      
      // Verificar se ainda podemos responder
      try {
        if (!interaction.replied && interaction.deferred) {
          await interaction.editReply({ embeds: [embed] });
        } else if (!interaction.replied && !interaction.deferred) {
          await interaction.reply({ embeds: [embed], ephemeral: true });
        }
      } catch (replyError) {
        console.error(`[DEBUG] Erro ao responder interação:`, replyError.message);
      }
    }
  },
};