// The part of web-push 3.6.7 the watcher uses (the package ships no types).
declare module "web-push" {
  interface PushSubscription { endpoint: string; keys: { p256dh: string; auth: string } }
  const webpush: {
    setVapidDetails(subject: string, publicKey: string, privateKey: string): void;
    sendNotification(subscription: PushSubscription, payload: string, options?: { TTL?: number; urgency?: "very-low" | "low" | "normal" | "high" }): Promise<{ statusCode: number }>;
    generateVAPIDKeys(): { publicKey: string; privateKey: string };
  };
  export default webpush;
}
