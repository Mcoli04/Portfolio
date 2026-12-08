export type FollowUpStage = "after_applying" | "after_interview" | "no_response";

export interface FollowUpInput {
  candidateName: string;
  company: string;
  role: string;
  stage: FollowUpStage;
  contactName?: string;
  /** Something specific to mention, e.g. a topic from the interview. */
  highlight?: string;
}

export interface FollowUpEmail {
  subject: string;
  body: string;
}

/**
 * A short, polite follow-up email. Template-based on purpose: it only says
 * what the user told it, so it never invents details about the interview
 * or the candidate.
 */
export function generateFollowUpEmail(input: FollowUpInput): FollowUpEmail {
  const name = input.candidateName.trim() || "[Your name]";
  const company = input.company.trim() || "[Company]";
  const role = input.role.trim() || "[Role]";
  const greeting = input.contactName?.trim() ? `Dear ${input.contactName.trim()},` : `Dear ${company} Hiring Team,`;
  const highlight = input.highlight?.trim();

  switch (input.stage) {
    case "after_interview":
      return {
        subject: `Thank you — ${role} interview`,
        body: [
          greeting,
          "",
          `Thank you for taking the time to speak with me about the ${role} position. I enjoyed learning more about the team and the role.`,
          highlight ? `\nI especially appreciated our conversation about ${highlight}, and it made me even more excited about the opportunity.` : "",
          "",
          `I'm very interested in joining ${company} and would welcome the next steps. Please let me know if there's anything else I can share.`,
          "",
          "Kind regards,",
          name,
        ]
          .filter((line, i, all) => !(line === "" && all[i - 1] === ""))
          .join("\n"),
      };
    case "no_response":
      return {
        subject: `Following up — ${role} application`,
        body: [
          greeting,
          "",
          `I'm following up on my application for the ${role} position. I remain very interested in the role and in contributing to ${company}.`,
          highlight ? `\nSince applying, ${highlight}.` : "",
          "",
          "Could you let me know whether there's any update on the timeline? I'm happy to provide anything else you need.",
          "",
          "Thank you for your time,",
          name,
        ]
          .filter((line, i, all) => !(line === "" && all[i - 1] === ""))
          .join("\n"),
      };
    case "after_applying":
    default:
      return {
        subject: `Application for ${role}`,
        body: [
          greeting,
          "",
          `I recently applied for the ${role} position at ${company} and wanted to briefly introduce myself.`,
          highlight ? `\n${highlight}` : "",
          "",
          "I'd welcome the chance to discuss how I could contribute to your team. Thank you for considering my application.",
          "",
          "Kind regards,",
          name,
        ]
          .filter((line, i, all) => !(line === "" && all[i - 1] === ""))
          .join("\n"),
      };
  }
}
