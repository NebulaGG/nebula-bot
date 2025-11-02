const { PrismaClient } = require('@prisma/client');
const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');

const prisma = new PrismaClient();

async function importUsers() {
  console.log('🔄 Importando usuários...');
  
  const users = [];
  const usersFilePath = path.join(__dirname, 'cvs', 'users.csv');
  
  return new Promise((resolve, reject) => {
    fs.createReadStream(usersFilePath)
      .pipe(csv())
      .on('data', (row) => {
        users.push({
          id: row.id,
          discordId: row.discordId,
          createdAt: new Date(row.createdAt),
          updatedAt: new Date(row.updatedAt)
        });
      })
      .on('end', async () => {
        try {
          // Limpar tabela users
          await prisma.user.deleteMany({});
          console.log('✅ Tabela users limpa');
          
          // Inserir usuários
          for (const user of users) {
            await prisma.user.create({
              data: user
            });
          }
          
          console.log(`✅ ${users.length} usuários importados com sucesso!`);
          resolve();
        } catch (error) {
          console.error('❌ Erro ao importar usuários:', error);
          reject(error);
        }
      })
      .on('error', reject);
  });
}

async function importDisks() {
  console.log('🔄 Importando discos...');
  
  const disks = [];
  const disksFilePath = path.join(__dirname, 'cvs', 'disks.csv');
  
  return new Promise((resolve, reject) => {
    fs.createReadStream(disksFilePath)
      .pipe(csv())
      .on('data', (row) => {
        disks.push({
          id: row.id,
          name: row.name,
          azureDiskId: row.azureDiskId || null,
          userId: row.userId,
          validUntil: new Date(row.validUntil),
          isActive: row.isActive === 'true',
          createdAt: new Date(row.createdAt),
          updatedAt: new Date(row.updatedAt),
          vCpus: parseInt(row.vCpus),
          sizeGB: parseInt(row.sizeGB)
        });
      })
      .on('end', async () => {
        try {
          // Limpar tabela disks
          await prisma.disk.deleteMany({});
          console.log('✅ Tabela disks limpa');
          
          // Inserir discos
          for (const disk of disks) {
            await prisma.disk.create({
              data: disk
            });
          }
          
          console.log(`✅ ${disks.length} discos importados com sucesso!`);
          resolve();
        } catch (error) {
          console.error('❌ Erro ao importar discos:', error);
          reject(error);
        }
      })
      .on('error', reject);
  });
}

async function main() {
  try {
    console.log('🚀 Iniciando importação de dados CSV...');
    
    await importUsers();
    await importDisks();
    
    console.log('🎉 Importação concluída com sucesso!');
  } catch (error) {
    console.error('❌ Erro durante a importação:', error);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main();
}

module.exports = { importUsers, importDisks };