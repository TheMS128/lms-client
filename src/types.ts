import type { components } from './schema.js'

type Schemas = components['schemas']

export type Session = Schemas['SessionDto']
export type SubjectCard = Schemas['SubjectCardDto']
export type Course = Schemas['CourseDto']
export type StudentStatistics = Schemas['StudentStatisticsDto']
export type SubjectStatistics = Schemas['SubjectStatisticsDto']
export type Deadline = Schemas['DeadlineDto']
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

/** Лекция в форме преподавателя. */
export type Lecture = Schemas['LectureEditDto']
/** Файлы добавляются к форме отдельно, поэтому здесь их нет. */
export type LectureForm = Omit<Schemas['LectureFormDto'], 'files'>
export type LabSettings = Schemas['LabSettingsDto']
/** Файлы добавляются к форме отдельно, поэтому здесь их нет. */
export type LabForm = Omit<Schemas['LabFormDto'], 'files'>
export type TestSettings = Schemas['TestSettingsDto']
export type TestForm = Schemas['TestFormDto']
export type SavedQuestion = Schemas['QuestionEditDto']
export type QuestionForm = Schemas['QuestionFormDto']
export type SubjectAccess = Schemas['SubjectAccessDto']
export type TestResults = Schemas['TestResultsDto']
export type Gradebook = Schemas['GradebookDto']

/** Группы и люди, из которых выбирают участников отчёта. */
export type ReportOptions = Schemas['ReportOptionsDto']
/** Группа или выбранные студенты. Если оба поля null, в отчёт войдут все. */
export type StudentReportForm = Schemas['StudentReportDto']
/** Выбранные преподаватели. Если поле null, в отчёт войдут все. */
export type TeacherReportForm = Schemas['TeacherReportDto']
