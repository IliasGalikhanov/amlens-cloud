import { createSocket } from 'node:dgram';

// The address of the network card that leads outside, not of a Docker or
// VirtualBox one. Connecting a UDP socket only picks a route, it sends nothing.
export function lanAddress() {
  return new Promise((done) => {
    const socket = createSocket('udp4');
    const finish = (address) => { socket.close(); done(address); };
    socket.once('error', () => finish(null));
    socket.connect(53, '192.0.2.1', () => finish(socket.address().address));
  });
}
