import { io } from 'socket.io-client';

const socket = io(window.location.origin.includes('localhost') || window.location.origin.includes('127.0.0.1') 
  ? 'http://localhost:3001' 
  : window.location.origin);

export default socket;
