export const CREDENTIAL_CATEGORIES = [
  "账号密码",
  "服务器",
  "API密钥",
  "金融支付",
  "软件许可",
  "其他",
] as const;

export interface CredentialRecord {
  id: number;
  title: string;
  category: string;
  account: string;
  has_secret: boolean;
  has_extra: boolean;
  url: string;
  tags: string[];
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface CredentialListResponse {
  items: CredentialRecord[];
  total: number;
}

export interface CountItem {
  name: string;
  count: number;
}

export interface CredentialMetaResponse {
  categories: CountItem[];
  tags: CountItem[];
}

export interface RevealCredentialResponse {
  id: number;
  secret: string;
  extra: string;
}

export interface CredentialFormPayload {
  title: string;
  category: string;
  account: string;
  secret: string;
  extra: string;
  clearSecret: boolean;
  clearExtra: boolean;
  url: string;
  tags: string[];
  notes: string;
}
