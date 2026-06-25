from __future__ import annotations

MEETING_KEYWORDS = (
    'zoom', 'teams', 'google meet', 'webex', 'whereby', 'bluejeans',
    'gotomeeting', 'skype', 'ringcentral', 'cisco webex',
)

WORK_KEYWORDS = (
    'code', 'visual studio', 'cursor', 'vscode', 'pycharm', 'intellij', 'word', 'excel',
    'powerpoint', 'outlook', 'slack', 'figma', 'notion', 'jira', 'human',
    'guardian', 'terminal', 'powershell', 'cmd', 'git', 'docker', 'postman', 'obsidian',
    'google docs', 'sheets', 'meet', 'call center', 'salesforce',
)

ENTERTAINMENT_KEYWORDS = (
    'youtube', 'netflix', 'spotify', 'steam', 'epic games', 'twitch', 'discord',
    'tiktok', 'instagram', 'facebook', 'reddit', 'game', 'minecraft', 'roblox',
    'prime video', 'hulu', 'disney', 'vlc', 'media player',
)

BREAK_KEYWORDS = ('break', 'rest', 'pause', 'lock screen', 'screensaver')


def classify_window_title(title: str) -> str:
    """Return meeting | work | entertainment | break | neutral."""
    if not title or not title.strip():
        return 'neutral'
    lower = title.lower().strip()
    for kw in BREAK_KEYWORDS:
        if kw in lower:
            return 'break'
    for kw in MEETING_KEYWORDS:
        if kw in lower:
            return 'meeting'
    for kw in ENTERTAINMENT_KEYWORDS:
        if kw in lower:
            return 'entertainment'
    for kw in WORK_KEYWORDS:
        if kw in lower:
            return 'work'
    return 'neutral'
