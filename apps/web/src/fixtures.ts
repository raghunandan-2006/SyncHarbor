import {
  BookOpen,
  FileText,
  Map,
  Notebook,
  PanelsTopLeft,
  PenTool,
} from "lucide-react";
export const documents = [
  {
    id: "brief",
    title: "Launch brief",
    owner: "Maya Chen",
    time: "12 min ago",
    icon: FileText,
    tone: "mint",
    intro:
      "Introduce the new workspace to a small group of design partners. Our first release should help a team move from a rough idea to a shared plan in one sitting.",
    section: "What we want to learn",
    detail:
      "Can a new teammate find the latest brief, spot an open decision, and pick up a task without a walkthrough?",
  },
  {
    id: "system",
    title: "Design system",
    owner: "Theo Park",
    time: "1 hr ago",
    icon: PenTool,
    tone: "violet",
    intro:
      "Our interface should feel familiar across writing, review, and planning. Keep the reading surface quiet and reserve strong color for decisions.",
    section: "Color and emphasis",
    detail:
      "Use one accent for the primary action. Pair each status color with a short label so the meaning survives without color.",
  },
  {
    id: "notes",
    title: "Weekly team notes",
    owner: "Iris Bell",
    time: "3 hr ago",
    icon: Notebook,
    tone: "amber",
    intro:
      "The research team finished five interviews this week. Everyone found the new navigation, but two readers missed the link to the brief.",
    section: "Next discussion",
    detail:
      "Try a shorter title in the sidebar and review the mobile layout with the team on Friday.",
  },
  {
    id: "research",
    title: "Research synthesis",
    owner: "Theo Park",
    time: "Yesterday",
    icon: BookOpen,
    tone: "blue",
    intro:
      "Small teams keep decisions in several places. People often look for the person who made a decision before looking for the file.",
    section: "Findings",
    detail:
      "A short list of recent authors and clearly named documents helped people retrace the last design review.",
  },
  {
    id: "map",
    title: "Customer journey map",
    owner: "Maya Chen",
    time: "Mon",
    icon: Map,
    tone: "rose",
    intro:
      "Map the path from first invitation to a useful contribution. Capture where a new teammate pauses and what helps them continue.",
    section: "First visit",
    detail:
      "Lead with the work the team has already started. Give the reader one clear place to return.",
  },
  {
    id: "review",
    title:
      "Accessibility review for small screens, keyboard navigation and high contrast display settings",
    owner: "Iris Bell",
    time: "Dec 9",
    icon: PanelsTopLeft,
    tone: "mint",
    intro:
      "Review the launch experience on narrow screens and with larger text.",
    section: "Review checklist",
    detail:
      "Follow each link with a keyboard. Check that moving focus never hides the current action.",
  },
];
export const tasks = [
  {
    name: "Review launch copy",
    due: "Today",
    owner: "Maya Chen",
    lane: 1,
    tag: "Content",
  },
  {
    name: "Prepare design handoff",
    due: "Tomorrow",
    owner: "Maya Chen",
    lane: 0,
    tag: "Design",
  },
  {
    name: "Plan partner interviews",
    due: "Dec 18",
    owner: "Maya Chen",
    lane: 0,
    tag: "Research",
  },
  {
    name: "Check mobile breakpoints",
    due: "Dec 16",
    owner: "Theo Park",
    lane: 1,
    tag: "Design",
  },
  {
    name: "Summarize feedback",
    due: "Dec 11",
    owner: "Iris Bell",
    lane: 2,
    tag: "Research",
  },
  {
    name: "Outline release notes",
    due: "Dec 12",
    owner: "Maya Chen",
    lane: 2,
    tag: "Content",
  },
];
export const lanes = ["To do", "In progress", "Done"];
export const docLink = (id: string) => "#/documents/" + id;
