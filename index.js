const { Client, GatewayIntentBits, PermissionFlagsBits, REST, Routes, SlashCommandBuilder } = require('discord.js');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
  ],
});

// Memory storage for sticky messages
const stickyMessages = new Map();

// Helper function to log actions
async function logToModLogs(guild, actionMessage) {
  if (!guild) return;
  const logChannel = guild.channels.cache.find(
    (ch) => ch.name === 'mod-logs' && ch.isTextBased()
  );

  if (logChannel) {
    const timestamp = new Date().toLocaleTimeString();
    logChannel.send(`📝 **[LOG - ${timestamp}]** ${actionMessage}`);
  }
}

// Build Slash Command (/say)
const sayCommand = new SlashCommandBuilder()
  .setName('say')
  .setDescription('Make the bot speak!')
  .addStringOption((option) =>
    option.setName('message').setDescription('The message you want the bot to say').setRequired(true)
  )
  .setIntegrationTypes([0, 1])
  .setContexts([0, 1, 2]);

client.once('ready', async () => {
  console.log(`Logged in as ${client.user.tag}!`);

  // Register slash command
  const rest = new REST({ version: '10' }).setToken(client.token);
  try {
    await rest.put(Routes.applicationCommands(client.user.id), {
      body: [sayCommand.toJSON()],
    });
    console.log('Slash commands registered successfully!');
  } catch (error) {
    console.error('Failed to register slash commands:', error);
  }
});

// Slash Command Handler
client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === 'say') {
    const textToSay = interaction.options.getString('message');
    await interaction.reply({ content: textToSay });

    if (interaction.guild) {
      logToModLogs(
        interaction.guild,
        `🗣️ **/say used** by **${interaction.user.tag}** in ${interaction.channel}:\n> "${textToSay}"`
      );
    }
  }
});

// Welcome New Members
client.on('guildMemberAdd', async (member) => {
  const channel = member.guild.channels.cache.find(
    (ch) => ch.name === 'welcome' && ch.isTextBased()
  );

  if (channel) {
    channel.send(`🎉 Welcome to the server, ${member}! We are glad to have you here!`);
  }
  logToModLogs(member.guild, `📥 **User Joined:** ${member.user.tag} (${member.id})`);
});

// Text Commands Handler (!say, !kick, !sticky)
client.on('messageCreate', async (message) => {
  if (message.author.bot) return;

  const isAdmin = message.member?.permissions.has(PermissionFlagsBits.Administrator);
  const requiredRoleName = 'Bot Controller'; 
  const hasRole = message.member?.roles.cache.some((role) => role.name === requiredRoleName);

  // 1. COMMAND: !say <message>
  if (message.content.startsWith('!say ')) {
    if (!isAdmin && !hasRole) {
      return message.reply('❌ You do not have permission to control this bot!');
    }

    const textToSay = message.content.slice(5).trim();
    if (!textToSay) return message.reply('Please provide a message for me to send!');

    try {
      await message.delete();
    } catch (err) {}

    message.channel.send(textToSay);
    logToModLogs(
      message.guild, 
      `🗣️ **!say used** by **${message.author.tag}** in ${message.channel}:\n> "${textToSay}"`
    );
  }

  // 2. COMMAND: !kick @user
  if (message.content.startsWith('!kick')) {
    const canKick = message.member?.permissions.has(PermissionFlagsBits.KickMembers) || isAdmin || hasRole;
    if (!canKick) {
      return message.reply('❌ You do not have permission to kick members!');
    }

    const targetMember = message.mentions.members.first();
    if (!targetMember) {
      return message.reply('Please mention a user to kick! Example: `!kick @username`');
    }

    if (!targetMember.kickable) {
      return message.reply('❌ I cannot kick this user! Their role might be higher than mine or they are an Admin.');
    }

    try {
      await targetMember.send('be good next time.').catch(() => {});
      await targetMember.kick('Kicked by bot command');
      message.channel.send(`✅ Successfully kicked **${targetMember.user.tag}**.`);

      logToModLogs(
        message.guild, 
        `👞 **User Kicked:** **${targetMember.user.tag}** was kicked by **${message.author.tag}**.`
      );
    } catch (error) {
      console.error(error);
      message.reply('❌ An error occurred while trying to kick the user.');
    }
  }

  // 3. COMMAND: !sticky <message>
  if (message.content.startsWith('!sticky')) {
    if (!isAdmin && !hasRole) {
      return message.reply('❌ You do not have permission to set sticky messages!');
    }

    const stickyText = message.content.slice(7).trim();

    if (stickyText.toLowerCase() === 'stop' || stickyText.toLowerCase() === 'off') {
      if (stickyMessages.has(message.channel.id)) {
        const currentData = stickyMessages.get(message.channel.id);
        if (currentData.lastMessageId) {
          try {
            const oldMsg = await message.channel.messages.fetch(currentData.lastMessageId);
            if (oldMsg) await oldMsg.delete();
          } catch (e) {}
        }
        stickyMessages.delete(message.channel.id);
        message.channel.send('📌 Sticky message cleared for this channel.');
        logToModLogs(message.guild, `📌 **Sticky Message Removed** in ${message.channel} by **${message.author.tag}**.`);
        return;
      } else {
        return message.channel.send('There is no active sticky message in this channel.');
      }
    }

    if (!stickyText) {
      return message.reply('Please provide text for the sticky message! Example: `!sticky Check out the server rules!`');
    }

    const formattedText = `📌 **STICKY MESSAGE:**\n${stickyText}`;
    const sentMsg = await message.channel.send(formattedText);

    stickyMessages.set(message.channel.id, {
      text: formattedText,
      lastMessageId: sentMsg.id,
    });

    try {
      await message.delete();
    } catch (err) {}

    logToModLogs(
      message.guild, 
      `📌 **New Sticky Message** set in ${message.channel} by **${message.author.tag}**:\n> "${stickyText}"`
    );
    return;
  }

  // Sticky Message Handler
  if (stickyMessages.has(message.channel.id)) {
    const stickyData = stickyMessages.get(message.channel.id);

    if (stickyData.lastMessageId) {
      try {
        const oldMsg = await message.channel.messages.fetch(stickyData.lastMessageId);
        if (oldMsg) await oldMsg.delete();
      } catch (err) {}
    }

    const newMsg = await message.channel.send(stickyData.text);
    stickyData.lastMessageId = newMsg.id;
    stickyMessages.set(message.channel.id, stickyData);
  }
});

// Reads DISCORD_TOKEN from environment variables on Render
client.login(process.env.DISCORD_TOKEN);
