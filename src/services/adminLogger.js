const axios = require('axios');
const { EmbedBuilder } = require('discord.js');
const emojis = require('../config/emojis.json');

class AdminLogger {
  constructor() {
    this.webhookUrl = process.env.DISCORD_WEBHOOK;
  }

  async logCommand(commandName, adminUser, targetUser, details, success = true) {
    if (!this.webhookUrl) {
      console.warn('DISCORD_WEBHOOK não configurado - logs não serão enviados');
      return;
    }

    try {
      const embed = new EmbedBuilder()
        .setTitle(`${success ? emojis.success : emojis.error} Comando Administrativo: /${commandName}`)
        .setColor(success ? '#00FF00' : '#FF0000')
        .addFields(
          { name: `${emojis.shield} Administrador`, value: `<@${adminUser.id}> (${adminUser.tag})`, inline: true },
          { name: `${emojis.gear} Comando`, value: `/${commandName}`, inline: true },
          { name: `${emojis.clock} Timestamp`, value: `<t:${Math.floor(Date.now() / 1000)}:F>`, inline: true }
        )
        .setTimestamp();

      // Adicionar usuário alvo se fornecido
      if (targetUser) {
        embed.addFields(
          { name: `${emojis.user} Usuário Alvo`, value: `<@${targetUser}> (${targetUser})`, inline: true }
        );
      }

      // Adicionar detalhes específicos do comando
      if (details && Object.keys(details).length > 0) {
        const detailsText = Object.entries(details)
          .map(([key, value]) => `**${key}:** ${value}`)
          .join('\n');
        
        embed.addFields(
          { name: `${emojis.info} Detalhes`, value: detailsText, inline: false }
        );
      }

      // Adicionar footer com status
      embed.setFooter({ 
        text: success ? 'Comando executado com sucesso' : 'Comando falhou',
        iconURL: success ? undefined : 'https://cdn.discordapp.com/emojis/1234567890123456789.png'
      });

      const payload = {
        embeds: [embed.toJSON()],
        username: 'Aurora Admin Logger',
        avatar_url: 'https://cdn.discordapp.com/avatars/1234567890123456789/avatar.png'
      };

      await axios.post(this.webhookUrl, payload);
      console.log(`Log enviado para webhook: /${commandName} por ${adminUser.tag}`);

    } catch (error) {
      console.error('Erro ao enviar log para webhook:', error.message);
    }
  }

  // Método específico para comando /criar
  async logCreateDisk(adminUser, targetUserId, diskName, days, success = true, error = null) {
    const details = {
      'Nome do Disco': diskName,
      'Validade': `${days} dias`,
      'Data de Expiração': `<t:${Math.floor((Date.now() + (days * 24 * 60 * 60 * 1000)) / 1000)}:F>`
    };

    if (!success && error) {
      details['Erro'] = error;
    }

    await this.logCommand('criar', adminUser, targetUserId, details, success);
  }

  // Método específico para comando /associar
  async logAssociateDisk(adminUser, targetUserId, diskName, success = true, error = null) {
    const details = {
      'Disco Associado': diskName
    };

    if (!success && error) {
      details['Erro'] = error;
    }

    await this.logCommand('associar', adminUser, targetUserId, details, success);
  }

  // Método específico para comando /desassociar
  async logDisassociateDisk(adminUser, targetUserId, diskName, success = true, error = null) {
    const details = {
      'Disco Desassociado': diskName
    };

    if (!success && error) {
      details['Erro'] = error;
    }

    await this.logCommand('desassociar', adminUser, targetUserId, details, success);
  }

  // Método para logs de manutenção
  async logMaintenance(action, details, success = true) {
    if (!this.webhookUrl) return;

    try {
      const embed = new EmbedBuilder()
        .setTitle(`${success ? emojis.maintenance : emojis.error} Manutenção Automática`)
        .setColor(success ? '#FFD700' : '#FF0000')
        .addFields(
          { name: `${emojis.gear} Ação`, value: action, inline: true },
          { name: `${emojis.clock} Timestamp`, value: `<t:${Math.floor(Date.now() / 1000)}:F>`, inline: true }
        )
        .setTimestamp();
T
      if (details && Object.keys(details).length > 0) {
        const detailsText = Object.entries(details)
          .map(([key, value]) => `**${key}:** ${value}`)
          .join('\n');
        
        embed.addFields(
          { name: `${emojis.info} Detalhes`, value: detailsText, inline: false }
        );
      }

      const payload = {
        embeds: [embed.toJSON()],
        username: 'Aurora Maintenance Logger',
        avatar_url: 'https://cdn.discordapp.com/avatars/1234567890123456789/maintenance.png'
      };

      await axios.post(this.webhookUrl, payload);
      console.log(`Log de manutenção enviado: ${action}`);

    } catch (error) {
      console.error('Erro ao enviar log de manutenção:', error.message);
    }
  }
}

// Exportar instância singleton
module.exports = new AdminLogger();