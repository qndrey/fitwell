import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/server';
import art from '../ui/generated/shareArt';

/**
 * The large pictures of a share card, one at a time and only when a person makes a card, so no view has to carry them. A resource and not a tool:
 * nothing here is for the model. Where the chat does not let a view read resources, the view draws the card with its own small pictures.
 */
export function registerShareArt(server: McpServer) {
  server.registerResource(
    'Share card pictures',
    new ResourceTemplate('fitwell://share-art/{name}', { list: undefined }),
    { description: 'A picture the workout player and the milestone page draw on a share card.', mimeType: 'image/webp' },
    async (uri, { name }) => {
      const blob = Object.hasOwn(art, String(name)) ? art[String(name)] : undefined;
      if (!blob) throw new Error('No such picture.');
      return { contents: [{ uri: uri.href, mimeType: 'image/webp', blob }] };
    },
  );
}
