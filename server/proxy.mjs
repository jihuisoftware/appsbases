const target='http://127.0.0.1:'+(process.env.APPSBASES_API_PORT||'4186')
export const operationsProxy = {'/api':{target},'/works/':{target}}
