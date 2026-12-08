export type PlanPriority = "low" | "medium" | "high";
export type PlanStatusFilter = "active" | "due" | "done" | "all";

export interface PlanRecord {
  id: number;
  title: string;
  description: string;
  tags: string[];
  priority: PlanPriority;
  remind_at: string;
  repeat_days: number;
  status: "active" | "done";
  notified_at: string;
  completed_at: string;
  created_at: string;
  updated_at: string;
}

export interface PlanListResponse {
  items: PlanRecord[];
  total: number;
}

export interface PlanActionResponse {
  plan: PlanRecord;
  cycled: boolean;
}

export interface PlanSummaryResponse {
  overdue_count: number;
  today_count: number;
  due_badge_count: number;
  soon_count: number;
  active_count: number;
  done_count: number;
  notify_configured: boolean;
  notify_provider: string;
  notify_provider_label: string;
}

export interface PlanTagItem {
  name: string;
  count: number;
}

export interface PlanTagListResponse {
  tags: PlanTagItem[];
}

export interface PlanFormPayload {
  title: string;
  description: string;
  tags: string[];
  priority: PlanPriority;
  remindAt: string;
  repeatDays: number;
}
