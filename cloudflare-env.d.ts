declare namespace Cloudflare {
  interface Env {
    DEPLOY_POD?: string;
    PUBLIC_APP_ORIGIN?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
