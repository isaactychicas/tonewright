// A stand-in for the Claude API, so the research flow can be tried with no key and no cost.
export function fakeClaude(rig, { breakFirst = false, stop = 'end_turn', bodies = [], delay = 0 } = {}) {
  let call = 0;
  return async (body, onEvent) => {
    bodies.push(structuredClone(body)); call++;
    const wait = () => delay ? new Promise(r => setTimeout(r, delay)) : null;
    const want = /Song: (.*)\nArtist: (.*)/.exec(body.messages[0].content) || [];
    const send = async (i, start, deltas) => {
      onEvent({ type: 'content_block_start', index: i, content_block: start });
      for (const d of deltas) onEvent({ type: 'content_block_delta', index: i, delta: d });
      onEvent({ type: 'content_block_stop', index: i }); await wait();
    };
    const tool = (name, input) => [{ type: 'server_tool_use', id: 't', name, input: {} }, (s => [{ type: 'input_json_delta', partial_json: s.slice(0, 7) }, { type: 'input_json_delta', partial_json: s.slice(7) }])(JSON.stringify(input))];
    const usage = { input_tokens: 9000, cache_read_input_tokens: 20000, server_tool_use: { web_search_requests: call === 1 ? 1 : 0 } };
    onEvent({ type: 'message_start', message: { id: 'm', role: 'assistant', content: [], usage } });
    if (call === 1 && stop === 'end_turn') {
      await send(0, ...tool('web_search', { query: `${want[2]} ${want[1]} guitar rig` }));
      await send(1, { type: 'web_search_tool_result', tool_use_id: 't', content: [{ type: 'web_search_result', title: 'x', url: rig.sources[0].url }] }, []);
      await send(2, ...tool('web_fetch', { url: rig.sources[0].url }));
      onEvent({ type: 'message_delta', delta: { stop_reason: 'pause_turn', container: { id: 'c1' } }, usage: { output_tokens: 500 } });
      return;
    }
    const out = structuredClone(rig); if (breakFirst && call === 2) out.chain[0].helix.model = 'Made_Up';
    const t = 'Here is the patch.\n```json\n' + JSON.stringify(out) + '\n```';
    await send(0, { type: 'text', text: '' }, [{ type: 'text_delta', text: t.slice(0, 900) }, { type: 'text_delta', text: t.slice(900) }]);
    onEvent({ type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 4000 } });
  };
}
