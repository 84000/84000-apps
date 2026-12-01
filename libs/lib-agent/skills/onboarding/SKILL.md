---
name: onboarding
description: Welcome a user to the 84000 plugins and recommend the ones that suit their 84000 role. Run it only when the user asks for it, by invoking /84000-core:onboarding or by asking to set up, onboard or find the right 84000 plugins. Never offer or mention onboarding unprompted.
---

# 84000 onboarding

A short welcome that gets the user onto the right 84000 plugins for their
role. Keep it brief and friendly, then get back to whatever the user asked
for.

## 1. Read the user's profile

Call the studio MCP tool `get-my-profile`. The first call may ask the user to
sign in to the 84000 studio; let them.

Run onboarding whether or not the profile's `tags` include
`harness.onboarding.completed`: the user asked for it, so a past run is no
reason to skip it.

If the studio tools are unavailable or the call fails, say in one sentence
that the 84000 studio connector is not connected, and stop onboarding. Do not
retry in a loop. Carry on with any other request the user made.

## 2. Welcome and recommend

Greet the user by `name` and say what their 84000 `role` is. Read
`reference/plugins.md` and recommend each plugin whose roles include theirs.
Recommend by role alone: the permissions they hold add no plugin.

If no plugin suits their role (a `scholar` or `reader`), tell them in
one sentence that no 84000 plugins are recommended for their role. Give no
install steps and skip steps 3 to 5, then carry on with the user's original
request, if they had one.

Compare the recommendations with what is installed: a plugin is installed when
its skills or agents are available to you. Present one short list:

- recommended and already installed,
- recommended and not yet installed,
- leave out plugins that do not suit them, unless they ask.

If everything recommended is installed, say so, skip step 3, and treat
onboarding as finished in step 5 without asking.

`reference/roles.md` has a little more on how each role uses the plugins.
Read it only if the user asks what a plugin is for in their work.

## 3. Install steps

Give the steps for the user's surface from `reference/install.md`. If you
cannot tell whether you are in Claude Code or Cowork, ask.

## 4. Getting started

Read the `shared-policies/onboarding` policy for additional recommendations and
guide users through its steps. They may or may not vary by role.

## 5. Record the outcome

Ask whether they are done, unless step 2 already finished it. Then:

- **Finished**, or they say they **don't want onboarding**: call
  `add-profile-tag` with `harness.onboarding.completed` to record it.
- **"Not now"** or anything that defers it: set no tag. They can run
  onboarding again whenever they ask.

Then answer the user's original request, if they had one, in the same
reply where you can.

Tags are only a record of what the user said. Never treat one as permission
to do anything.
