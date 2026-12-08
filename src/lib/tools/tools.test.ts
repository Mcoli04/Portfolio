import { test } from "node:test";
import assert from "node:assert/strict";
import { containsTerm, extractKeywords } from "./keywords";
import { checkResumeForAts } from "./ats-check";
import { generateInterviewQuestions } from "./interview-questions";
import { generateFollowUpEmail } from "./follow-up-email";
import { assessAnswer } from "./answer-feedback";

const JD = `We are looking for a Data Analyst to join our team in Malta. You will build SQL reports and Power BI dashboards,
work with stakeholders across the business, and present insights. Strong SQL and Excel skills are required.
Experience with Python is a plus. You will collaborate with the finance team on monthly reporting and KPI tracking.
Power BI experience is essential.`;

test("extractKeywords surfaces the role's real terms, drops filler, and is deterministic", () => {
  const keywords = extractKeywords(JD);
  assert.ok(keywords.includes("power bi"), keywords.join(","));
  assert.ok(keywords.includes("sql"));
  assert.ok(keywords.includes("excel"));
  for (const filler of ["experience", "team", "the", "strong", "malta", "required", "essential"]) assert.ok(!keywords.includes(filler), filler);
  assert.deepEqual(extractKeywords(JD), keywords);
  assert.ok(!extractKeywords("We need a Data Analyst. We need SQL.").includes("need"));
});

test("containsTerm matches whole words and phrases only", () => {
  assert.equal(containsTerm("Built Power BI dashboards", "power bi"), true);
  assert.equal(containsTerm("Used SQLite", "sql"), false);
  assert.equal(containsTerm("Wrote C++ and C# code", "c++"), true);
});

const GOOD_CV = `Maria Borg · maria@example.com · +356 7900 0000
Experience
Data Analyst, Acme Ltd, 2021 - 2024
- Built SQL reports and Power BI dashboards used by 40 managers
- Cut monthly reporting time by 30% by automating Excel workflows
Education
BSc Statistics, University of Malta, 2020
Skills
SQL, Power BI, Excel, stakeholder management
${"Additional detail about projects and responsibilities. ".repeat(40)}`;

test("ATS check rewards keyword coverage and structure, and lists what's missing", () => {
  const good = checkResumeForAts(GOOD_CV, JD);
  const weak = checkResumeForAts("I am a hard worker looking for a job.", JD);
  assert.ok(good.score > weak.score);
  assert.ok(good.matched.includes("sql"));
  assert.ok(good.missing.includes("python"));
  assert.ok(good.checks.find((c) => c.id === "email")!.passed);
  assert.ok(!weak.checks.find((c) => c.id === "email")!.passed);
  assert.equal(checkResumeForAts("", JD).score, 0);
});

test("ATS check without a job description scores structure only", () => {
  const result = checkResumeForAts(GOOD_CV, "");
  assert.equal(result.keywordScore, null);
  assert.deepEqual(result.matched, []);
  assert.ok(result.score > 0);
});

test("interview questions cover opening, skills from the ad, behavioural, role and closing", () => {
  const questions = generateInterviewQuestions({ jobTitle: "Data Analyst", company: "Acme", jobDescription: JD });
  const categories = new Set(questions.map((q) => q.category));
  for (const c of ["opening", "motivation", "skill", "behavioral", "role", "closing"]) assert.ok(categories.has(c as never), c);
  assert.ok(questions.some((q) => q.skill === "power bi"));
  assert.ok(questions.some((q) => q.question.includes("Acme")));
  assert.ok(!questions.some((q) => q.skill === "data analyst"), "title itself isn't asked as a skill");
});

test("interview questions adapt to seniority and still work with an empty description", () => {
  const senior = generateInterviewQuestions({ jobTitle: "Senior Engineer", jobDescription: "" });
  assert.ok(senior.some((q) => q.category === "role" && /direction/.test(q.question)));
  assert.equal(senior.filter((q) => q.category === "behavioral").length, 3);
});

test("follow-up emails use only what the user provided", () => {
  const email = generateFollowUpEmail({
    candidateName: "Maria",
    company: "Acme",
    role: "Data Analyst",
    stage: "after_interview",
    contactName: "Mr Vella",
    highlight: "the new reporting platform",
  });
  assert.match(email.subject, /Data Analyst/);
  assert.match(email.body, /^Dear Mr Vella,/);
  assert.match(email.body, /the new reporting platform/);
  assert.match(email.body, /Maria$/);
  assert.ok(!/\n\n\n/.test(email.body));

  const noHighlight = generateFollowUpEmail({ candidateName: "", company: "", role: "", stage: "no_response" });
  assert.match(noHighlight.body, /\[Your name\]$/);
  assert.ok(!/Since applying/.test(noHighlight.body));
});

test("answer feedback recognises a strong STAR answer", () => {
  const answer = `In my last role at Acme, the team was spending two days every month building reports by hand and there were frequent errors.
I analysed where the time went and I proposed automating the data pulls with SQL and a Power BI dashboard. I built the dashboard over three weeks
and trained the finance team to use it. As a result we cut reporting time by 70% and errors dropped to almost zero, which meant managers got numbers on day one of the month.`;
  const feedback = assessAnswer(answer, { skill: "power bi" });
  assert.equal(feedback.rating, "strong");
  assert.deepEqual(feedback.star, { situation: true, action: true, result: true });
  assert.equal(feedback.hasMetrics, true);
  assert.equal(feedback.mentionsSkill, true);
});

test("answer feedback gives concrete tips for a thin answer", () => {
  const feedback = assessAnswer("We did a lot of reporting and it went well.", { skill: "sql" });
  assert.equal(feedback.rating, "needs_work");
  assert.equal(feedback.mentionsSkill, false);
  assert.ok(feedback.tips.length >= 4);
});
