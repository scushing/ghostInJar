import { SlashCommandBuilder } from 'discord.js';
import { readFile } from 'node:fs/promises';
import { getRecentMessages, addMessage } from '../db/sqlite.js';
import { chat } from '../llm/openaiAdapter.js';

const MAX_INPUT_CHARS = parseInt(process.env.OPENAI_MAX_INPUT_CHARS || '20000', 10);
let cachedPrefix = null;

function truncate(s, n = 800) {
  if (!s) return s;
  const str = String(s);
  if (str.length <= n) return str;
  if (n <= 0) return '';
  const suffix = '...<truncated>';
  if (n <= suffix.length) return str.slice(0, n);
  return str.slice(0, n - suffix.length) + suffix;
}

function shortSingleLine(s, n = 300) {
  if (!s) return '';
  const line = String(s).split(/\\r?\\n/)[0];
  return line.length <= n ? line : line.slice(0, n) + '...';
}

function messageContentLength(msg) {
  if (!msg || typeof msg.content === 'undefined' || msg.content === null) return 0;
  return String(msg.content).length;
}

function trimMessagesToLimit(systemMsg, history, userPrompt, limit) {
  const safeLimit = Number.isFinite(limit) && limit > 0 ? limit : 20000;
  const trimmedHistory = [...history];
  let promptContent = String(userPrompt ?? '');

  let total = messageContentLength(systemMsg) + messageContentLength({ content: promptContent });
  for (const msg of trimmedHistory) total += messageContentLength(msg);

  while (total > safeLimit && trimmedHistory.length > 0) {
    const removed = trimmedHistory.shift();
    total -= messageContentLength(removed);
  }

  if (total > safeLimit) {
    const allowed = Math.max(0, safeLimit - messageContentLength(systemMsg));
    promptContent = truncate(promptContent, allowed);
    total = messageContentLength(systemMsg) + messageContentLength({ content: promptContent });
  }

  return {
    messages: [systemMsg, ...trimmedHistory, { role: 'user', content: promptContent }],
    totalChars: total,
    promptUsed: promptContent
  };
}

export default {
  data: new SlashCommandBuilder()
    .setName('ask')
    .setDescription('Ask the integrated LLM a question')
    .addStringOption(opt => opt.setName('prompt').setDescription('Your prompt').setRequired(true)),

  async execute(interaction) {
    const prompt = interaction.options.getString('prompt');

    const who = interaction.user?.tag ?? interaction.user?.username ?? interaction.user?.id;
    console.log(`[ask] Received /ask from ${who} (prompt_length=${prompt?.length ?? 0})`);

    await interaction.deferReply();

    if (cachedPrefix === null) {
      try {
        cachedPrefix = await readFile('data/prefix.txt', 'utf8');
      } catch (err) {
        const shortMsg = shortSingleLine(err?.message || String(err), 300);
        console.warn(`[ask] Unable to read data/prefix.txt: ${shortMsg}`);
        cachedPrefix = '';
      }
    }

    const promptWithPrefix = cachedPrefix ? `${cachedPrefix}\n\n${prompt}` : prompt;

    // build conversation: system prompt + recent messages
    const recent = getRecentMessages(interaction.user.id, 8);
    const systemMsg = { role: 'system', content: 'You are a helpful assistant in Discord.' };
    const history = recent.map(row => ({ role: row.role, content: row.content }));
    const { messages, totalChars, promptUsed } = trimMessagesToLimit(
      systemMsg,
      history,
      promptWithPrefix,
      MAX_INPUT_CHARS
    );

    console.log(`[ask] Context size=${totalChars} chars (limit=${MAX_INPUT_CHARS})`);

    try {
      const assistant = await chat(messages);

      // persist user and assistant messages
      addMessage(interaction.user.id, 'user', prompt);
      addMessage(interaction.user.id, 'assistant', assistant);

      console.log(`[ask] Responding to ${who} (assistant_length=${assistant?.length ?? 0})`);
      await interaction.editReply(assistant);
    } catch (err) {
      const shortMsg = shortSingleLine(err?.message || String(err), 300);
      console.error(`[ask] LLM error: ${shortMsg}`);
      await interaction.editReply('Error contacting LLM. Try again later.');
    }
  }
};
