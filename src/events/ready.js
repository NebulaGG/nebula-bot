const { Events } = require('discord.js');
const winston = require('winston');

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    })
  ]
});

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    logger.info(`✅ Nebula está online!`);
    logger.info(`🤖 Logado como: ${client.user.tag}`);
    logger.info(`🏠 Servidores: ${client.guilds.cache.size}`);
    logger.info(`👥 Usuários: ${client.users.cache.size}`);
    
    // Definir status do bot - Serviço Online
    client.user.setPresence({
      activities: [{
        name: '🟢 Serviço Online',
        type: 0 // PLAYING
      }],
      status: 'online' // Status verde (online)
    });
    
    logger.info('� Status definido: Serviço Online');
  }
};