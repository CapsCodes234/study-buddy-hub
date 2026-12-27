// Core data types for the Study Tracker

export type Status = 'Red' | 'Amber' | 'Green' | null;

export interface Subject {
  id: string;
  sourceName?: string; // Name before disambiguating courses with the same title
  name: string;
  weight?: number; // Optional weight for weighted progress calculation
  color: string; // Accent color for the subject
  // Extended fields for Supabase-backed subject selection
  userSubjectId?: string;
  catalogueSubjectId?: string;
  customSubjectId?: string;
  syllabusVersionId?: string | null;
  catalogueCode?: string | null;
  customCode?: string | null;
  qualificationLabel?: string | null;
  catalogueSlug?: string | null;
  source?: 'catalogue' | 'custom' | 'local';
  sortOrder?: number;
  version?: number;
}

export interface Bullet {
  id: string;
  subjectId: string;
  mainTopic: string;
  subtopic: string;
  bulletText: string;
  topicNumber?: string;
  outcomeNumber?: string;
  status: Status;
  comment: string;
  done: boolean;
  createdAt: string;
  updatedAt: string;
  // AI-ready fields (future use)
  aiConfidence?: number;
  aiSuggestions?: string[];
  linkedPaperIds?: string[];
}

export interface PastPaper {
  id: string;
  subjectId: string;
  componentId: string;
  year: number;
  session: 'May/June' | 'Oct/Nov' | 'Feb/Mar' | 'Specimen';
  paper: string;
  variant?: '1' | '2' | '3' | '4' | '5';
  rawScore?: number;
  totalMarks: number;
  percentageScore?: number;
  durationUsed?: number;
  completed: boolean;
  attemptDate?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  // AI-ready fields (future use)
  linkedTopicIds?: string[];
  aiAnalysis?: string;
  difficulty?: 'easy' | 'medium' | 'hard';

  // Backwards-compatible aliases (older UI/components)
  score?: number;
  comment?: string;
}

// Confidence states (4-state system)
export type ConfidenceState = 'not_started' | 'in_progress' | 'confident' | 'needs_revision';
