# Broadcast

## Overview

The `/broadcast` admin command sends a localized message to every active user. The admin drafts Portuguese, English, and Spanish versions, reviews a preview with confirm/cancel controls, and receives a delivery summary.

## Business Rules

- Restricted to admin users by `adminMiddleware`.
- Does not consume usage limits.
- Each language step (`pt`, `en`, `es`) accepts a message or `/skip`; at least one message is required before delivery.
- Each user receives the message matching their language, falling back to English, then Portuguese, then Spanish.
- Preview text is HTML-escaped and split into Telegram-safe chunks, preserving HTML entities and surrogate pairs.
- Confirm and cancel buttons are bound to the current preview message ID; stale or already consumed previews keep their keyboard disabled.
- Starting a broadcast requires the admin session to be in the `confirm` step and no other broadcast to be running.
- If recipient lookup fails or another broadcast is already running, the preview keyboard stays available so the admin can retry.
- After a start is accepted, the preview keyboard is disabled and the session is reset before delivery runs in the background.
- Messages are escaped and split into chunks; Telegram 429 responses retry only the failing chunk after `parameters.retry_after` seconds, up to 3 attempts.
- Recipients are processed with a 50 ms delay between users to respect Telegram rate limits.
- Delivery classifies each recipient as sent, failed, or blocked (403 or `bot was blocked by the user`).

## User Flow

```mermaid
sequenceDiagram
    participant A as Admin
    participant B as Bot
    participant H as BroadcastHandler
    participant R as UserRepository
    participant T as Telegram API

    A->>B: /broadcast
    B->>H: onCommand
    H->>A: broadcast_prompt_pt
    A->>B: Portuguese message or /skip
    H->>A: broadcast_prompt_en
    A->>B: English message or /skip
    H->>A: broadcast_prompt_es
    A->>B: Spanish message or /skip
    H->>H: escape + split preview
    H->>A: preview with Confirm/Cancel buttons
    A->>B: Confirm
    B->>H: callback_query broadcast_confirm
    H->>R: findActiveUsers
    alt lookup fails or broadcast already running
        H->>A: keep preview keyboard for retry
    else accepted
        H->>H: disable preview keyboard
        H->>A: broadcast_started
        H->>H: resetSession
        H->>T: deliver chunks per user (retry 429)
        H->>A: broadcast_completed summary
    end
```

## State Machine

```mermaid
stateDiagram-v2
    [*] --> PromptPt : /broadcast
    PromptPt --> PromptEn : text or /skip
    PromptEn --> PromptEs : text or /skip
    PromptEs --> Confirm : preview sent
    PromptEs --> PromptEs : preview failed
    Confirm --> Cancelled : Cancel
    Confirm --> Ready : Confirm with messages
    Confirm --> Confirm : busy or lookup failed
    Confirm --> NoMessages : Confirm without messages
    Ready --> Delivering : accepted, session reset
    Delivering --> Completed : summary sent
    Cancelled --> [*]
    NoMessages --> [*]
    Completed --> [*]
```

## Technical Notes

- Handler: `BroadcastHandler`.
- Registered as an admin handler with `hasUsageLimits = false`.
- Events: `msg:text` advances the draft or skips a language; `callback_query` handles `broadcast_confirm` and `broadcast_cancel`.
- Preview split uses `splitMessage` and HTML escaping uses `escapeHtml`.
- Delivery is detached from the update lifecycle so the reset session is persisted before the long-running send loop; this prevents overwriting concurrent session changes (for example `/language`) made during delivery.
- `findActiveUsers` filters blocked users and yields users with their stored language for fallback selection.
- Telegram 429 errors are retried per chunk using `parameters.retry_after`, bounded by `MAX_SEND_ATTEMPTS`.
