# ghostInJar — Discord LLM Bot

Quick scaffold for a Discord bot that forwards prompts to an LLM and stores short per-user conversation history in SQLite.

Prereqs
- Node.js >= 18
- A Discord bot token and application client id
- An OpenAI API key (or compatible endpoint)

Setup

1. Install dependencies:

```bash
yarn install
```

2. Create `.env` from `.env.example` and fill values.

3. Run the bot (development):

```bash
yarn start
```

Usage
- Use `/ask` with a `prompt` string to query the LLM. The bot keeps a short recent message history per user in `data.sqlite`.

Privileged intents
- If your bot needs to read raw message content (for example, to respond to non-slash messages), Discord requires the privileged "Message Content Intent" to be enabled in the Developer Portal for your bot. Requesting this intent without it enabled will cause an error: "Used disallowed intents".

- This scaffold requests only the minimal `Guilds` intent by default. To opt in to message content, set `USE_MESSAGE_CONTENT=true` in your `.env` and enable the "Message Content Intent" for your bot in the Discord Developer Portal, then restart the bot. Note that global permission/provisioning changes in Discord can take a few minutes to apply.

Next steps (TBD)
- Add moderation checks
- Add streaming responses for long outputs
- Add configuration for model selection and system prompts
