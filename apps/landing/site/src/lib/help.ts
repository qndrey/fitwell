// The questions and the troubleshooting tips: all of them on the Help page, a few of the questions on the home page too.

export type Question = { q: string; a: string | string[] };

export const FAQS: Question[] = [
  {
    q: "Is Fitwell free?",
    a: "Yes, right now it is. You only need your own Claude or ChatGPT account. The servers cost me money, so if a lot more people join, I may have to ask for something to cover them. If that happens, I'll tell you before anything changes.",
  },
  {
    q: "Is this medical advice?",
    a: "No. Calories, burn and macros are estimates to help you plan. Talk to a doctor or dietitian for medical questions.",
  },
  {
    q: "Can I rely on the allergy checks?",
    a: "They are a help, not a guarantee. Product data can be incomplete, so always read the label.",
  },
  {
    q: "Where does the food data come from?",
    a: "Generic foods come from the Danish national food database (Frida), with English names. Packaged products come from Open Food Facts.",
  },
  {
    q: "Can I bring a friend?",
    a: "Yes. Tell them to add Fitwell from this page and sign up with their own email address. Once they are in, ask your assistant to send them a friend request, and you choose what each of you shares.",
  },
  {
    q: "Can I do a challenge with friends?",
    a: "Yes, and it is built to be friendly. A challenge counts days: with a finished workout, with your protein at your own goal, or with enough steps. Only a few days a week count, so a rest day never costs a point, and it is never about weight. Only friends can be invited, nothing is read until you join, everyone sees one number per person, and you get one results email when it closes.",
  },
  {
    q: "What can my friends see?",
    a: "Nothing, until you decide. Connecting with a friend shares nothing. For each friend you choose, one kind at a time, whether they see your workouts, your consistency (streaks, no numbers), your templates and recipes, or your body data, and you can take any of it back. Friends see counts and names, never weights or notes, and your weight only if you share body data with that friend. You can connect by nickname, so you never have to hand out your email address.",
  },
  {
    q: "Can a friend coach me?",
    a: "Yes, if you want. A friend offers, you accept, and you choose two things separately: whether they see how the workouts they assign went (sets, effort and notes of those workouts only), and whether they see your daily calorie and macro totals, never what you ate. They always see whether an assigned workout was done, skipped or is overdue. They never see your weight, your other workouts or anything else you log, a plan or target they send changes nothing until you accept it, and either of you can end it at any time. Fitwell does not check that a coach is qualified, and none of it is medical advice.",
  },
  {
    q: "Can I plan meals with someone I live with?",
    a: "Yes. Invite a friend to a household (up to six people) and you share one meal plan and one shopping list, each with your own portion. Only the plan, the portions and the shopping ticks are shared. Your goals, allergies, dislikes and what you ate stay yours: nobody in the household can see them, and a warning about an allergy is shown only to the person it is about.",
  },
  {
    q: "Can it remember an injury?",
    a: "If you tell your assistant and agree to it being saved. It keeps the body area, your own words, what to avoid and the dates. Searches, workouts and templates then flag exercises that load that area, and swaps put the others first. Fitwell does not diagnose, never calls an exercise safe, and never shows an injury to friends or on a card. It is in your export and deleted with your account.",
  },
  {
    q: "What are Fitwell's skills?",
    a: "Short guides that Fitwell gives your assistant for common tasks: logging food, training, planning a week, reviews, friends and coaching. Assistants that support skills from a connector, such as Claude Code, pick them up on their own; in other apps Fitwell works without them.",
  },
  {
    q: "Will Fitwell email me?",
    a: "Only if you ask. A Sunday summary, a nudge after a few quiet days, a morning reminder when a workout your coach assigned is due, and a Monday summary of your trainees if you coach are each a separate switch, off until you ask your assistant to turn them on, and every email has an unsubscribe link.",
  },
  {
    q: "Which devices does it work on?",
    a: "It is early days. Fitwell is a standard connector and has been tested in Claude, ChatGPT and Cursor. Android has not been tested yet.",
  },
];

export const TROUBLES: Question[] = [
  {
    q: "I didn't get a sign-in email",
    a: [
      "Check that you typed the address you want to use. Emails are limited to a few per hour per address, so wait a little before asking again.",
      "The code comes from login@fitwell.fyi, so check your spam folder too. It lasts 10 minutes; after that, start signing in again from your assistant.",
      "New to Fitwell and on shared Wi-Fi, at a gym for example? Only a few new people can sign up from one connection each hour. Try mobile data instead.",
    ],
  },
  {
    q: "The code doesn't work",
    a: "Use the code from the newest email. A code lasts 10 minutes and allows 5 tries. After that, close the sign-in window and start again from your assistant for a new code.",
  },
  {
    q: "The link in the email says to type the code instead",
    a: "The link only works in the browser where you started signing in, so that nobody else can use a sign-in you didn't start. Type the 6-digit code into the Fitwell sign-in window instead.",
  },
  {
    q: "It says there were too many sign-in attempts",
    a: "Each address can ask for 5 codes an hour. Wait an hour, then sign in again from your assistant.",
  },
  {
    q: "Fitwell doesn't show up in the app on my phone",
    a: "In Claude, add the connector on the web or desktop first, at claude.ai/customize/connectors. It then appears in the app on your phone when you're signed in to the same account.",
  },
  {
    q: "My assistant asks me to sign in to Fitwell again",
    a: "A sign-in stays valid while you use Fitwell and ends after 60 days without use. Sign in again from your assistant's list of connectors or apps; your data is kept.",
  },
  {
    q: "A food isn't found",
    a: "Generic foods use the English names from the Danish database, so try a plain name (\"rye bread\", \"skyr\"). For packaged food, give the assistant the barcode or ask it to search Open Food Facts, which is sometimes slow. If nothing fits, it logs an estimate and says so.",
  },
];
