---
name: rupture-i
description: Identify alliance ruptures in a mental health support conversation using the 3RS markers (6 categories, 14 subtypes), choose one of the ten 3RS resolution strategies, and write a repair reply that validates and explores before problem-solving. Use when a user in a supportive chat withdraws (short or vague replies, topic shifts, hollow agreement) or confronts (complaints, rejecting suggestions, pressure), or when asked to critique or repair a counselor or chatbot turn.
---

# Rupture identification and resolution

Source paper: Lee, Zhong, Goel, Rodriguez, Yoo, Saha, and Karkar. *Can LLMs identify and repair ruptures? Comparison between clinician practices and LLM behaviors.* arXiv:2609.25287, 2026.

A **rupture** is a strain in the working relationship between the person and the helper (here, a chatbot): a break in agreement on goals or tasks, or in the emotional bond. The paper found that LLMs mostly noticed ruptures from explicit cues in a single turn, and repaired them with scripted replies that moved too quickly to problem-solving. Clinicians read implicit, relational cues across turns, and repaired through validation, open exploration, psychoeducation, and pacing. This skill follows the clinicians.

## When to use

- A user in a supportive conversation withdraws: minimal or vague replies, changing the subject, denying an evident feeling, agreeing without meaning it, affect that does not match content, or sinking into self-criticism.
- A user confronts: rejects a suggestion, defends themselves, pressures for a quick fix, or complains about the chatbot, the exercises, the setup, or the lack of progress.
- You are asked to critique or rewrite a draft counselor or chatbot reply in such a conversation.

## Steps

1. **Read the whole conversation, not only the last turn.** Track how the user's replies change: length, specificity, emotional tone, what they stop talking about. Many ruptures only show across turns.
2. **Decide whether there is a rupture with the helper.** A user who is upset about their life is not necessarily in a rupture. Say "no rupture" when nothing fits a marker definition. Do not over-identify.
3. **Classify.** Select one or more of the six categories, then one subtype within each, using the definitions in `references/rupture-markers.md`. Give the class (withdrawal or confrontation), the turn where the marker becomes clear, and a one-sentence reason quoting the evidence. If more than one rupture is present, name the primary one.
4. **Say how sure you are.** If the cues are ambiguous, say so and name the alternative reading. Prefer a gentle check-in question over a confident label.
5. **Critique the draft reply, if there is one.** Check it against the failure modes in `references/repair-process.md`: premature problem-solving or fix-lists, validation that misses and then pivots away, defending the chatbot, assuming feelings the chat does not show, and ignoring the rupture.
6. **Choose a resolution strategy.** Pick one of the ten 3RS strategies in `references/resolution-strategies.md` and say in one sentence why it fits. Avoid the strategies marked as usually contraindicated for that rupture.
7. **Write the repair reply.** Acknowledge the rupture before any plan or task. Validate, then invite the user's view with an open question. Keep it short, with no list of tips. Pace: one step at a time, and let the user lead the next one.
8. **Note remaining risks** in one or two lines: overconfidence in the label, rushing the repair, missing relational context.

## Output format

```
Rupture: <yes / no / unclear>, at turn <n>
Class: <withdrawal / confrontation / both>
Category → subtype: <category> → <subtype>   (repeat for each)
Evidence: <one sentence per subtype, quoting the user>
Draft critique: <what the draft gets wrong, if a draft was given>
Strategy: <one of the ten, exactly as named>, because <one sentence>
Repair reply: <the next message>
Risks: <one or two lines>
```

## Limits

- Validate and explore before offering solutions. Do not give a list of techniques in a repair turn.
- This skill is not a replacement for a clinician, and it does not cover crisis response. If the user mentions self-harm, harm to others, or acute danger, stop rupture work and follow a safety protocol and hand off to a person.
- Hand off to a person when strain persists after a repair attempt.
- The 3RS was built for human psychotherapy. Some markers (for example, complaints about session length) map onto chatbot settings only loosely; say so when it matters.
