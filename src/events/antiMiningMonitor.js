const { Events } = require('discord.js');
const antiMiningService = require('../services/antiMiningService');
const winston = require('winston');

// Logger específico para o evento
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({ filename: 'anti-mining-monitor.log' })
  ]
});

// Configurações do monitoramento
const MONITOR_CONFIG = {
  targetChannelId: '1408963570280042627',
  targetGuildId: '1389105664621678665'
};

module.exports = {
  name: Events.MessageCreate,
  async execute(message) {
    try {
      // Verificar se a mensagem é do canal e servidor corretos
      if (message.channel.id !== MONITOR_CONFIG.targetChannelId || 
          message.guild.id !== MONITOR_CONFIG.targetGuildId) {
        return;
      }

      // Ignorar mensagens de bots (exceto nosso monitor)
      if (message.author.bot && !isMonitorBot(message.author)) {
        return;
      }

      logger.info(`Analisando mensagem no canal de monitoramento: ${message.id}`);

      // Detectar atividades de mineração
      const hasMiningActivity = antiMiningService.detectMiningActivity(message.content, message.embeds);
      
      if (hasMiningActivity) {
        logger.warn(`Atividade de mineração detectada na mensagem: ${message.id}`);
        
        // Extrair IP do embed
        const extractedIP = antiMiningService.extractIPFromEmbeds(message.embeds);
        
        if (extractedIP) {
          logger.warn(`IP extraído: ${extractedIP}`);
          
          // Executar ações punitivas
          const result = await antiMiningService.executePunishment(
            extractedIP, 
            message.author.id, 
            message.guild.id, 
            message.channel.id, 
            message.id,
            message.client
          );
          
          if (result.success) {
            logger.info(`Sistema de mineração executado com sucesso para IP: ${extractedIP} [${result.executionId}]`);
            logger.info(`Resumo: VM ${result.vmName} removida, disco ${result.diskName} desassociado, DM ${result.dmSent ? 'enviada' : 'falhou'}`);
          } else {
            logger.warn(`Falha no sistema de mineração para IP: ${extractedIP} - ${result.reason} [${result.executionId || 'N/A'}]`);
          }
        } else {
          logger.warn('Atividade de mineração detectada, mas nenhum IP encontrado nos embeds');
        }
      }
      
    } catch (error) {
      logger.error('Erro no monitoramento anti-mineração:', error);
    }
  }
};

// Função para verificar se é o bot monitor
function isMonitorBot(author) {
  // Adicione aqui a lógica para identificar seu bot monitor
  // Por exemplo, verificar o ID do bot ou nome específico
  return author.username.includes('monitor') || 
         author.username.includes('Monitor') ||
         author.username.includes('RESERVA') ||
         author.id === process.env.MONITOR_BOT_ID; // Adicione o ID do bot monitor no .env se necessário
}