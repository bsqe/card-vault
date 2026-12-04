export interface CardRecord {
  id: number;
  title: string;
  url: string;
  username: string;
  has_password: boolean;
  tags: string[];
  notes: string;
  cover_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface CardListResponse {
  items: CardRecord[];
  total: number;
}

export interface TagItem {
  name: string;
  count: number;
}

export interface TagListResponse {
  tags: TagItem[];
}

export interface AuthStatusResponse {
  authenticated: boolean;
}

export interface RevealPasswordResponse {
  id: number;
  password: string;
}

export interface CardFormPayload {
  title: string;
  url: string;
  username: string;
  password: string;
  clearPassword: boolean;
  tags: string[];
  notes: string;
  coverFile: File | null;
  removeCover: boolean;
}
