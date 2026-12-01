import { migrate } from './test-db';

export default function setup() {
  migrate();
}
