const { send } = require('../shikimori');
const { getKinshipProgress } = require('../kinship-site-engine');

module.exports = async (req, res) => {
  return send(res, 200, getKinshipProgress());
};
