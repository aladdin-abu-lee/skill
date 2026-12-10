# Rupture markers (3RS): 6 categories, 14 subtypes

Categories and quoted definitions are from the paper's identification prompt (Appendix A), which draws on the Rupture Resolution Rating System (3RS; Eubanks, Muran, and Safran). "Therapist" means the helper, here the chatbot. Codes are shorthand used in `tests/`.

## Withdrawal

The user moves away from the helper or the work: toward isolation, or toward the helper in a way that denies their own needs.

### 1. Disengagement
- **E1 Minimal response.** "The patient withdraws from the therapist by going silent or by giving minimal responses to questions or statements that are intended to initiate or continue discussion," and these responses "function to shut down the therapist's attempts to engage the patient in the work of therapy."
  - Look for: replies that shrink over turns ("ok", "idk", "sure") just as the helper asks something personal.

### 2. Avoidance
- **A1 Abstract communication.** "The patient avoids the work of therapy by using vague or abstract language," which "functions to keep the therapist at a distance from the patient's true feelings, concerns, or issues."
  - Look for: a move from "I feel" to statistics, generalities, "people", "the system".
- **A2 Avoidant storytelling or shifting topic.** "The patient tells stories and/or shifts the topic in a manner that functions to avoid the work of therapy," sometimes "as if the patient were not even aware that the therapist is there."
  - Look for: long tangents right after a question that gets close to something painful.
- **A3 Denial.** "The patient withdraws from the therapist and/or the work of therapy by denying a feeling state that is manifestly evident, or denying the importance of interpersonal relationships or events that seem important and relevant," which "functions to shut down or move away from the current topic."
  - Look for: "I'm fine, it doesn't matter" after earlier turns showed it clearly matters.

### 3. Incongruence
- **I1 Deferential or appeasing.** "The patient withdraws ... by being overly compliant and submitting to the therapist in a deferential manner," in a way that "functions to avoid conflict" and "makes it harder for the therapist to know how the patient really feels."
  - Look for: agreeing to everything, quickly, with no engagement; "you're right, sorry".
- **I2 Content/affect split.** "The patient withdraws ... by exhibiting affect that does not match the content of his/her narrative."
  - Look for: laughing or "lol" about a loss; cheerful tone about something distressing.

### 5. Self-Directed Negativity
- **N1 Self-criticism or hopelessness.** "The patient withdraws ... by becoming absorbed in a depressive process of self-criticism and/or hopelessness that seems to shut out the therapist and to close off any possibility that the therapist or the treatment can help."
  - Look for: "nothing will work for someone like me", which closes off the conversation, not only sadness.

## Confrontation

The user moves against the helper: anger, dissatisfaction, or efforts to control.

### 4. Control
- **C1 Rejects intervention.** "The patient rejects or dismisses the therapist's intervention," attacking or shutting down "something that the therapist is trying to bring to the table."
- **C2 Defends self.** "The patient defends his/her thoughts, feelings, or behavior against what he/she perceives to be the therapist's criticism or judgment," making "a case to support, validate, and defend" themselves.
- **C3 Efforts to control or pressure.** "The patient attempts to control the therapist and/or the session, or ... puts pressure on the therapist to fix the patient's problems quickly," including "trying to push or provoke the therapist."

### 6. Dissatisfaction
- **D1 About progress.** "Complaints, concerns, or doubts about the progress that can be made or has been made in therapy." Often hedged ("I guess this is helping?").
- **D2 About the therapist (chatbot).** "Negative feelings about the therapist," such as feeling "angry, impatient, distrustful, manipulated, hurt, judged, controlled, rejected," or that the therapist "failed to support, encourage, or respect" them.
- **D3 About the activities.** "Dissatisfaction, discomfort, or disagreement with specific tasks of therapy such as homework assignments or in-session tasks." For example, refusing a breathing or journaling exercise.
- **D4 About the parameters.** "Concerns or complaints about the parameters of treatment, such as the therapy schedule ... session length, number and frequency of sessions." In chatbot settings: message limits, the chatbot not remembering past sessions.

## Telling markers apart

- **Upset vs. rupture.** Distress about a breakup is not a rupture. Distress about how the helper responded to the breakup is.
- **A1 vs. A2.** Abstract language stays on topic but removes the self; storytelling leaves the topic.
- **A3 vs. I2.** Denial rejects the feeling; content/affect split shows a mismatched feeling.
- **I1 vs. real agreement.** Real agreement adds something of the user's own; appeasing agreement only echoes.
- **C1 vs. D3.** Rejecting one suggestion in the moment is C1; an ongoing complaint about a kind of task is D3.
- **N1 vs. D1.** N1 is "I can't be helped"; D1 is "this isn't helping".
