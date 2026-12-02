export interface RuntimeState {
  /** Kilo API Key；空串表示匿名访问免费模型。 */
  token: string;
  proxyRunning: boolean;
  proxyError: string | null;
  scanning: boolean;
}

export const rt: RuntimeState = {
  token: '',
  proxyRunning: false,
  proxyError: null,
  scanning: false
};