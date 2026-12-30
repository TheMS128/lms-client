import type { components } from './schema.js'

type Schemas = components['schemas']

export type Session = Schemas['SessionDto']
export type SubjectCard = Schemas['SubjectCardDto']
export type Course = Schemas['CourseDto']
export type FileInfo = Schemas['FileDto']
export type Lab = Schemas['LabPageDto']
export type LabReview = Schemas['LabReviewDto']
export type Submission = Schemas['LabSubmissionDto']
export type Draft = Schemas['ReviewDraft']
export type Requirement = Schemas['LabRequirement']
export type Grade = Schemas['GradeDto']
export type Test = Schemas['TestPageDto']
export type Attempt = Schemas['AttemptDto']
export type Question = Schemas['AttemptQuestionDto']
export type Answer = Schemas['AnswerDto']
export type AttemptResult = Schemas['AttemptResultDto']
