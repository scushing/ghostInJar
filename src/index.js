import fs from 'fs';
import path from 'path';
import { Client, GatewayIntentBits, Collection, REST, Routes } from 'discord.js';
import dotenv from 'dotenv';

dotenv.config();

const TOKEN = process.env.DISCORD_TOKEN;
const GUILD_ID = process.env.GUILD_ID; // optional, useful for quick dev command registration
const CLIENT_ID = process.env.CLIENT_ID;

function isPlaceholder(v) {
  return !v || String(v).trim() === '' || String(v).startsWith('your_');
}

const tokenMissing = isPlaceholder(TOKEN);
const clientIdMissing = isPlaceholder(CLIENT_ID);
const guildIdMissing = isPlaceholder(GUILD_ID);

if (tokenMissing) {
  console.warn('DISCORD_TOKEN is not set or contains a placeholder; skipping bot login.');
  console.warn('Create a .env from .env.example and set DISCORD_TOKEN and CLIENT_ID to run the bot.');
}

// Use minimal intents by default. Request `MessageContent` only if explicitly enabled
// because `MessageContent` is a privileged intent and will cause "Used disallowed intents"
// errors unless enabled in the Developer Portal for the bot.
const intents = [GatewayIntentBits.Guilds];
if (process.env.USE_MESSAGE_CONTENT === '1' || process.env.USE_MESSAGE_CONTENT === 'true') {
  intents.push(GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent);
  console.log('USE_MESSAGE_CONTENT=true; requesting GuildMessages and MessageContent intents. Ensure the privileged intent is enabled in the Developer Portal.');
} else {
  console.log('Message content intent disabled. To enable, set USE_MESSAGE_CONTENT=true and enable the privileged intent in the Developer Portal.');
}

const client = new Client({ intents });
client.commands = new Collection();

// simple in-memory cooldowns
const cooldowns = new Map();

// load commands
const commands = [];
const commandsPath = path.resolve('src/commands');
if (fs.existsSync(commandsPath)) {
  const commandFiles = fs.readdirSync(commandsPath).filter(f => f.endsWith('.js'));
  for (const file of commandFiles) {
    const filePath = path.join(commandsPath, file);
    const commandModule = await import(filePath);
    const command = commandModule.default;
    if (command && command.data) {
      client.commands.set(command.data.name, command);
      commands.push(command.data.toJSON());
    }
  }
}

// register commands: prefer guild registration during dev, fall back to global when no GUILD_ID
if (!commands.length) {
  // no commands present — nothing to register
} else if (tokenMissing || clientIdMissing) {
  console.log('Skipping command registration — set CLIENT_ID and DISCORD_TOKEN to register commands.');
} else {
  const rest = new REST({ version: '10' }).setToken(TOKEN);
  try {
    if (!guildIdMissing) {
      console.log('Registering commands to guild:', GUILD_ID);
      await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
      console.log('Guild commands registered');
    } else {
      console.log('GUILD_ID not set; registering global application commands (may take up to an hour to propagate).');
      await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
      console.log('Global commands registered');
    }
  } catch (err) {
    console.error('Failed to register commands:', err);
  }
}

function handleClientReady() {
  try {
    const tag = client.user?.tag ?? client.user?.username ?? '<unknown>';
    console.log(`Logged in as ${tag}`);
  } catch (e) {
    console.log('Client ready (could not resolve user tag).');
  }
}

// Listen for both events to be compatible with discord.js v14 and v15+
client.on('ready', handleClientReady);
client.on('clientReady', handleClientReady);

client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand()) return;
  const command = client.commands.get(interaction.commandName);
  if (!command) return;

  // basic cooldown per-user per-command
  const key = `${interaction.user.id}:${interaction.commandName}`;
  const now = Date.now();
  const cooldown = cooldowns.get(key) || 0;
  const COOLDOWN_MS = 2000;
  if (now < cooldown) {
    return interaction.reply({ content: 'Please slow down a bit.', ephemeral: true });
  }
  cooldowns.set(key, now + COOLDOWN_MS);

  try {
    await command.execute(interaction, { client });
  } catch (err) {
    console.error('Command execution error:', err);
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp({ content: 'There was an error while executing the command.', ephemeral: true });
    } else {
      await interaction.reply({ content: 'There was an error while executing the command.', ephemeral: true });
    }
  }
});

if (!tokenMissing) {
  client.login(TOKEN);
} else {
  console.log('Bot not started because DISCORD_TOKEN is not configured.');
}
