// services/userService.js
/**
 * UserService — Encapsulates user account, OTP lookup, history, and UU PDP erasure logic.
 * Enforces routes -> services -> repositories boundary.
 */
const { userRepo, historyRepo } = require('../repositories');

class UserService {
  static async findOrCreateByPhoneHash(phoneHash, metadata = { source: 'otp_auth' }) {
    let user = await userRepo.findByHash(phoneHash);
    if (!user) {
      user = await userRepo.insert({
        phoneHash,
        firebaseUid: null,
        metadata,
      });
    }
    return user;
  }

  static async findByHash(phoneHash) {
    return userRepo.findByHash(phoneHash);
  }

  static async findByFirebaseUid(uid) {
    return userRepo.findByFirebaseUid(uid);
  }

  static async deleteUserData(userHash) {
    return userRepo.deleteByHash(userHash);
  }

  static async getUserHistory(userHash, limit = 20, offset = 0) {
    return historyRepo.findByUserHash(userHash, limit, offset);
  }
}

module.exports = UserService;
