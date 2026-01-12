import dotenv from 'dotenv';
import { createServer } from './server';
import { logInfo } from './utils/logger';

dotenv.config();

const port = Number(process.env.PORT || 3000);
const { httpServer } = createServer();

httpServer.listen(port, () => {
  logInfo({ event_type: 'server_listening', port });
});
