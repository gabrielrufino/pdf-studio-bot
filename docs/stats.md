# Stats

## Overview

The `/stats` admin command reports aggregate usage and audience metrics for the bot: total users, users who processed PDFs today, users who blocked the bot, plan distribution, language distribution, and feedback count.

## Business Rules

- Restricted to admin users by `adminMiddleware`.
- Does not consume usage limits.
- Reads all metrics concurrently from user and feedback repositories.
- Displays only languages with a count greater than zero.
- Formats the response as HTML with localized labels.

## User Flow

```mermaid
sequenceDiagram
    participant A as Admin
    participant B as Bot
    participant H as StatsHandler
    participant U as UserRepository
    participant F as FeedbackRepository

    A->>B: /stats
    B->>H: onCommand
    par gather metrics
        H->>U: countAll
        H->>U: countActiveToday
        H->>U: countBlocked
        H->>U: countByPlanType
        H->>U: countByLanguage
        H->>F: count
    end
    H->>H: format localized HTML summary
    H->>A: statistics message
```

## State Machine

```mermaid
stateDiagram-v2
    [*] --> Collecting : /stats
    Collecting --> Rendering : metrics loaded
    Rendering --> Sent : statistics reply sent
    Sent --> [*]
```

## Technical Notes

- Handler: `StatsHandler`.
- Registered as an admin handler with `hasUsageLimits = false` and no interactive events.
- `countActiveToday` counts users whose `last_usage_date` matches today (processed PDFs today).
- `countBlocked` counts users with `is_bot_blocked = true`.
- Plan and language counts default missing values to Free and English, matching repository aggregation behavior.
- Language labels use emoji flags from a local language-flag map, falling back to a globe icon for unknown languages.
