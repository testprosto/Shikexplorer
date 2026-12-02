const { shiki, send } = require('../shikimori');

module.exports = async (req, res) => {
  const id = req.query.id;
  if (!id) return send(res, 400, { error: 'Параметр id обязателен' });

  try {
    const data = await shiki(`/animes/${id}`);
    return send(res, 200, data);
  } catch (err) {
    return send(res, 500, { error: err.message });
  }
};
