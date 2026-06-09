# Contributing to J-O-

> Firebase-hosted AI Studio application.

## Prerequisites

- Node.js 18+
- A Gemini API key (set as `GEMINI_API_KEY` in `.env.local`)

## Setup

```sh
npm install
cp .env.local.example .env.local   # add your GEMINI_API_KEY
npm run dev
```

## Stack

- **Vite** — build tooling
- **Firebase** — hosting + Firestore
- **Gemini API** — AI backend

## Deployment

```sh
npm run build
firebase deploy
```

Commits follow [Conventional Commits](https://www.conventionalcommits.org/).
