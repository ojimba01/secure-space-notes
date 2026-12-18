# 2027 Required Learning: real phone and screen reader check

**Release blocker.** The training lock stays off until this check passes on a
real iPhone with VoiceOver and a real Android phone with TalkBack. Automated
checks and a phone-sized browser do not replace it.

About 10 minutes per phone, after the Training page is published with the lock
off. Use a test account set to Casework only. Practice uses made-up records;
nothing you do is saved to a client.

## iPhone with VoiceOver (Settings > Accessibility > VoiceOver)

1. Open the site in Safari and sign in. Open Training.
2. Swipe right through the page. VoiceOver should read "Required from January 1, 2027", each module title, its time, and a Start button.
3. Double-tap Start on Record a touchpoint. VoiceOver should read "Step 1 of 5" and the lesson points.
4. Swipe to Next and double-tap. On the practice step, check that Next, Check my work and Pause are never hidden behind the round Help button.
5. On step 3, swipe to the question. VoiceOver should read it as a group, then each answer as a radio button. Choose "Yes, a phone call does not count as the in-person visit" and double-tap Check answer. VoiceOver should read "Passed".
6. Turn VoiceOver off. Do the practice by touch: Record contact on Casey Example, 20 minutes, a note, Save contact, then Check my work.
7. Confirm "Saving a contact does not file anything in NJHMIS." shows in the form without tapping anything.
8. Select Pause, close Safari, open it again and select Resume. It should open at the same step.

## Android with TalkBack (Settings > Accessibility > TalkBack)

Repeat steps 1 to 8 in Chrome, with swipe right and double-tap.

## Record for each phone

| Check | Pass or fail | Note |
| --- | --- | --- |
| Page reads in order | | |
| No button hidden behind Help | | |
| Question read as a group of choices | | |
| Result read after Check answer | | |
| Practice done by touch | | |
| NJHMIS statement visible | | |
| Resume opens the same step | | |

## Also check on each phone

- Read aloud on a QA review step speaks the task and the records, and the same text is on screen.
- Training lock card: VoiceOver and TalkBack read "Training lock off" (or on).
- An account set to No training: the screen reads "Training has not been assigned" and Contact support opens the support form.

## Result

Record the phone, its system version, the screen reader, the date, who tested, and pass or fail for each step. Send it to the owner before the lock is turned on.
