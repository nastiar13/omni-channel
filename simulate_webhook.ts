import axios from 'axios';

async function simulate() {
    const webhookUrl = 'http://localhost:3001/webhook/waha';

    const createPayload = (text: string, id: string) => ({
        event: 'message',
        payload: {
            id: id,
            timestamp: Math.floor(Date.now() / 1000),
            from: '1234567890@c.us',
            body: text,
            hasMedia: false,
            _data: { notifyName: 'Test User' }
        }
    });

    console.log('--- Test 1: Debounce (combining messages) ---');
    await axios.post(webhookUrl, createPayload('Hello', 'msg_1'));
    console.log('Sent msg_1');
    await new Promise(r => setTimeout(r, 500));
    await axios.post(webhookUrl, createPayload('World', 'msg_2'));
    console.log('Sent msg_2');

    console.log('Waiting for processing...');
    await new Promise(r => setTimeout(r, 5000));

    console.log('--- Test 2: Interruption ---');
    await axios.post(webhookUrl, createPayload('What is the price?', 'msg_3'));
    console.log('Sent msg_3');

    // Wait enough to start processing but not finish (processing has initial delay of 1-4s)
    await new Promise(r => setTimeout(r, 2500));

    console.log('Sending interrupting message...');
    await axios.post(webhookUrl, createPayload('Actually, never mind', 'msg_4'));
    console.log('Sent msg_4');
}

simulate();
