export type ScormVersion =
  | '1.0'
  | '1.1'
  | '1.2'
  | '2004 1st Edition'
  | '2004 2nd Edition'
  | '2004 3rd Edition'
  | '2004 4th Edition'
  | 'HTML5'
  | 'Unknown';

export type SupportLevel =
  | 'Full'
  | 'Partial'
  | 'Source'
  | 'Asset'
  | 'Preview Only'
  | 'Unsupported';

export type VendorName =
  | 'Articulate Storyline'
  | 'Articulate Rise 360'
  | 'Adobe Captivate'
  | 'iSpring Suite'
  | 'ActivePresenter'
  | 'Lectora'
  | 'Custom HTML5'
  | 'Unknown';

export type ValidationSeverity = 'Error' | 'Warning' | 'Information';

export type ProjectStatus = 'Valid' | 'Warnings' | 'Errors' | 'Unchecked';

export interface ProjectSummary {
  id: string;
  name: string;
  courseTitle: string;
  description: string;
  scormVersion: ScormVersion;
  schemaVersion: string;
  manifestPath: string;
  nestedManifestWarning: boolean;
  totalSizeBytes: number;
  fileCount: number;
  scoCount: number;
  resourceCount: number;
  vendorName: VendorName;
  vendorVersion: string;
  vendorConfidence: number;
  editCapability: SupportLevel;
  validationStatus: ProjectStatus;
  errorCount: number;
  warningCount: number;
  createdAt: string;
  updatedAt: string;
  sourceType: 'zip' | 'folder' | 'fixture';
}

export interface ProjectFileEntry {
  id: string;
  projectId: string;
  relPath: string;
  name: string;
  ext: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  isDirectory: boolean;
  isMinified: boolean;
  editCapability: SupportLevel;
  updatedAt: string;
}

export interface ManifestMetadata {
  schema: string;
  schemaversion: string;
  title: string;
  description: string;
  language: string;
  keywords: string[];
  author: string;
  version: string;
}

export interface ManifestSequencingControlMode {
  choice: boolean;
  choiceExit: boolean;
  flow: boolean;
  forwardOnly: boolean;
}

export interface ManifestSequencing {
  controlMode: ManifestSequencingControlMode;
  attemptLimit?: number;
  attemptAbsoluteDurationLimit?: string;
  satisfiedByMeasure?: boolean;
  minNormalizedMeasure?: number;
  objectiveMeasureWeight?: number;
  rawXmlRulesCount: number;
  unsupportedRules: string[];
}

export interface ManifestItem {
  identifier: string;
  title: string;
  identifierref?: string;
  isvisible: boolean;
  parameters?: string;
  masteryScore?: number;
  maxTimeAllowed?: string;
  timeLimitAction?: string;
  dataFromLMS?: string;
  completionThreshold?: number;
  sequencing?: ManifestSequencing;
  children: ManifestItem[];
  launchUrl?: string;
  scormType?: 'sco' | 'asset' | 'unknown';
}

export interface ManifestOrganization {
  identifier: string;
  title: string;
  structure?: string;
  items: ManifestItem[];
}

export interface ManifestResource {
  identifier: string;
  type: string;
  scormType: 'sco' | 'asset' | 'unknown';
  href?: string;
  xmlBase?: string;
  files: string[];
  dependencies: string[];
}

export interface ParsedManifest {
  identifier: string;
  version: string;
  xmlBase?: string;
  scormVersion: ScormVersion;
  namespaces: Record<string, string>;
  metadata: ManifestMetadata;
  defaultOrganization: string;
  organizations: ManifestOrganization[];
  resources: ManifestResource[];
  rawXml: string;
  unknownTagsPreserved: string[];
  parseWarnings: string[];
}

export interface VendorDetectionResult {
  vendor: VendorName;
  version: string;
  confidence: number;
  editCapability: SupportLevel;
  reasons: string[];
  objectCapabilities: Array<{
    target: string;
    capability: SupportLevel;
    reason: string;
  }>;
}

export interface TextSegment {
  id: string;
  projectId: string;
  filePath: string;
  selector: string;
  nodeType: string;
  originalText: string;
  currentText: string;
  language: string;
  status: 'original' | 'edited' | 'translated';
  placeholders: string[];
}

export interface MediaAsset {
  id: string;
  projectId: string;
  filePath: string;
  mediaType: 'image' | 'audio' | 'video' | 'subtitle' | 'font' | 'document';
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  referencedBy: string[];
  duplicateGroup?: string;
  durationSec?: number;
  dimensions?: string;
}

export interface QuizOption {
  id: string;
  text: string;
  isCorrect: boolean;
  feedback?: string;
}

export type QuizQuestionType =
  | 'single_choice'
  | 'multiple_choice'
  | 'true_false'
  | 'fill_blank'
  | 'matching'
  | 'ordering'
  | 'numeric'
  | 'essay';

export interface QuizItem {
  id: string;
  projectId: string;
  filePath: string;
  questionType: QuizQuestionType;
  prompt: string;
  options: QuizOption[];
  correctAnswerText?: string;
  points: number;
  feedbackCorrect?: string;
  feedbackIncorrect?: string;
  maxAttempts?: number;
  timeLimitSec?: number;
  masteryScore?: number;
  editable: boolean;
  readOnlyReason?: string;
}

export interface ValidationIssue {
  id: string;
  code: string;
  severity: ValidationSeverity;
  category: 'ZIP' | 'Manifest' | 'References' | 'Media' | 'Runtime' | 'Security' | 'Sequencing';
  file: string;
  line?: number;
  message: string;
  cause: string;
  howToFix: string;
  autoFixable: boolean;
  status: 'open' | 'fixed' | 'ignored';
}

export interface ValidationReport {
  runId: string;
  projectId: string;
  scormVersion: ScormVersion;
  createdAt: string;
  summary: {
    errors: number;
    warnings: number;
    info: number;
    passedChecks: number;
    note: string;
  };
  issues: ValidationIssue[];
}

export interface RuntimeLogEntry {
  id: string;
  timestamp: string;
  standard: '1.2' | '2004';
  scoId: string;
  sessionId: string;
  method: string;
  element: string;
  value: string;
  returnValue: string;
  errorCode: string;
  errorString?: string;
}

export interface LearnerProfile {
  id: string;
  name: string;
  courseId: string;
  mode: 'normal' | 'browse' | 'review';
  credit: 'credit' | 'no-credit';
  simulateNetworkError: boolean;
  simulateCommitFailure: boolean;
}

export interface RuntimeAttemptState {
  attemptId: string;
  projectId: string;
  learnerId: string;
  scoId: string;
  standard: '1.2' | '2004';
  initialized: boolean;
  terminated: boolean;
  cmiValues: Record<string, string>;
  updatedAt: string;
}

export interface ProjectVersionSnapshot {
  id: string;
  projectId: string;
  label: string;
  note: string;
  kind: 'initial_backup' | 'recovered' | 'autosave' | 'manual' | 'pre_convert';
  fileCount: number;
  createdAt: string;
}

export interface ConverterCompatibilityReport {
  sourceVersion: ScormVersion;
  targetVersion: '1.2' | '2004 3rd Edition';
  canConvert: boolean;
  mappings: Array<{
    from: string;
    to: string;
    status: 'mapped' | 'partial' | 'loss';
    detail: string;
  }>;
  warnings: string[];
  estimatedDataLoss: string[];
}

export type ButtonActionType =
  | 'none'
  | 'popup'
  | 'next_slide'
  | 'prev_slide'
  | 'open_url'
  | 'scorm_complete';

export interface ButtonActionConfig {
  type: ButtonActionType;
  popupTitle?: string;
  popupMessage?: string;
  url?: string;
  openInNewTab?: boolean;
  completionStatus?: 'completed' | 'passed';
  scoreRaw?: string;
}

export interface VisualElementSelection {
  selector: string;
  filePath?: string;
  tagName: string;
  textContent: string;
  textEditable?: boolean;
  styles: {
    color: string;
    backgroundColor: string;
    fontSize: string;
    fontFamily: string;
    opacity?: string;
    letterSpacing?: string;
    lineHeight?: string;
    borderColor?: string;
    borderWidth?: string;
    borderStyle?: string;
    boxShadow?: string;

    textAlign: string;
    padding: string;
    borderRadius: string;
    fontWeight?: string;
    fontStyle?: string;
    textDecoration?: string;
    left?: string;
    top?: string;
    right?: string;
    bottom?: string;
    width?: string;
    height?: string;
    position?: string;
    zIndex?: string;
    display?: string;
    boxSizing?: string;
    animation?: string;
    transform?: string;
    filter?: string;
    transition?: string;
  };
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  movedUpSelector?: string;
  movedDownSelector?: string;
  attributes: Record<string, string>;
  buttonAction?: ButtonActionConfig;
  capability: SupportLevel;
  capabilityReason: string;
}

export interface SlideMediaItem {
  id: string;
  kind: 'image' | 'audio' | 'video';
  src: string;
  rawSrc: string;
  label: string;
  selector: string;
}

export interface SlideContext {
  slideKey: string;
  slideTitle: string;
  filePath: string;
  containerSelector: string;
  mediaItems: SlideMediaItem[];
}

export interface UndoStateSummary {
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  undoLabel?: string;
  redoLabel?: string;
}

export type TimelineItemKind =
  | 'heading'
  | 'text'
  | 'image'
  | 'audio'
  | 'video'
  | 'button'
  | 'shape'
  | 'element';

export interface SlideTimelineConfig {
  durationSec: number;
  autoPlay: boolean;
  autoAdvance: boolean;
  showPlayerBar: boolean;
}

export interface TimelineTrackItem {
  selector: string;
  label: string;
  kind: TimelineItemKind;
  startSec: number;
  durationSec: number;
  fadeInSec: number;
  fadeOutSec: number;
  hidden: boolean;
  locked: boolean;
}

export interface SlideTimelineData {
  slideKey: string;
  filePath: string;
  config: SlideTimelineConfig;
  tracks: TimelineTrackItem[];
}

export type AppLanguage = 'vi' | 'en';
